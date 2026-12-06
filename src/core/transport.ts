import type { Cache } from "./cache.ts"
import { errorText, TrackerError } from "./errors.ts"
import { createPacer, type Limits, MAX_PAUSE_MS, type PacerState, type Priority } from "./pacer.ts"

/** What a tracker says is left of its rate limit, when it says. */
export interface Budget {
  remaining: number
  /** When it fills up again, in milliseconds since the epoch, when known. */
  resetAt: number | null
}

export interface TransportStatus {
  pacer: PacerState
  budget: Budget | null
  /** The last background refresh that failed, so the status line can say. */
  lastError: string | null
}

export interface TransportOptions {
  baseUrl: URL
  headers: Record<string, string>
  limits: Limits
  cache: Cache
  /** What to tell a person whose token was refused: where to fix it. */
  authHint: string
  onChange?: () => void
  fetch?: typeof fetch
  timeoutMs?: number
}

export interface GetOptions<T> {
  /** How long an answer stays fresh enough to use without asking, in ms. */
  fresh: number
  parse: (body: unknown) => T
  priority?: Priority
  /**
   * Called with the new answer when a stale one was returned and the
   * refresh behind it came back. Without it, a stale answer is not used.
   */
  onUpdate?: (value: T) => void
  /** What of the reply to cache, and to parse. The rest is never written to disk. */
  keep?: (body: unknown) => unknown
}

export interface Got<T> {
  value: T
  /** When the answer was fetched. */
  at: number
}

export type Params = Record<string, string | number | readonly string[] | undefined>

const MAX_ATTEMPTS = 4
const MAX_REDIRECTS = 3

function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(header)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

const REMAINING = ["x-ratelimit-remaining", "ratelimit-remaining", "x-ratelimit-requests-remaining"]
const RESET = ["x-ratelimit-reset", "ratelimit-reset", "x-ratelimit-requests-reset"]

/** Reads the common rate-limit headers. Reset is seconds from now, epoch seconds or ms, or a date. */
export function budgetOf(headers: Headers, now: number): Budget | null {
  const remainingHeader = REMAINING.map((name) => headers.get(name)).find((value) => value !== null)
  if (remainingHeader === undefined || remainingHeader === null) return null
  const remaining = Number(remainingHeader)
  if (!Number.isFinite(remaining)) return null
  const resetHeader = RESET.map((name) => headers.get(name)).find((value) => value !== null) ?? null
  let resetAt: number | null = null
  if (resetHeader !== null) {
    const number = Number(resetHeader)
    if (!Number.isFinite(number)) resetAt = Date.parse(resetHeader) || null
    else if (number > 1e12) resetAt = number
    else if (number > 1e9) resetAt = number * 1000
    else resetAt = now + number * 1000
  }
  return { remaining, resetAt }
}

function messagesOf(body: unknown): string[] {
  if (typeof body !== "object" || body === null || !("errors" in body)) return []
  const errors = (body as { errors: unknown }).errors
  return Array.isArray(errors) ? errors.map((error) => String(error)) : []
}

export function cacheKey(path: string, params: Params): string {
  const query = Object.keys(params)
    .sort()
    .flatMap((name) => {
      const value = params[name]
      if (value === undefined) return []
      const values: string[] = typeof value === "string" || typeof value === "number" ? [String(value)] : [...value]
      return values.map((one) => `${encodeURIComponent(name)}=${encodeURIComponent(one)}`)
    })
    .join("&")
  return query ? `${path}?${query}` : path
}

/**
 * Every request to one tracker: paced, retried when the tracker asks for a
 * pause, cached on the way back. Providers build URLs and read replies;
 * this owns everything in between.
 */
export function createTransport(options: TransportOptions) {
  const onChange = options.onChange ?? (() => {})
  const doFetch = options.fetch ?? fetch
  const pacer = createPacer(options.limits, onChange)
  const inFlight = new Map<string, { ticket: number; promise: Promise<unknown> }>()
  let tickets = 0
  let budget: Budget | null = null
  let lastError: string | null = null

  function url(path: string, params: Params = {}): URL {
    const base = options.baseUrl.href.endsWith("/") ? options.baseUrl.href : `${options.baseUrl.href}/`
    const target = new URL(path.replace(/^\//, ""), base)
    for (const [name, value] of Object.entries(params)) {
      if (value === undefined) continue
      if (typeof value === "string" || typeof value === "number") target.searchParams.append(name, String(value))
      else for (const one of value) target.searchParams.append(name, one)
    }
    return target
  }

  async function attempt(method: string, target: URL, body: string | undefined, priority: Priority) {
    await pacer.acquire(priority)
    let response: Response
    try {
      response = await doFetch(target, {
        method,
        headers: {
          ...options.headers,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body }),
        redirect: "manual",
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      })
    } catch (error) {
      pacer.done({ slowDown: false })
      throw new TrackerError("network", `Can't reach ${target.host}: ${errorText(error)}`)
    }
    const now = Date.now()
    if (response.status === 429 || response.status === 503) {
      pacer.done({ slowDown: true, retryAfterMs: retryAfterMs(response.headers.get("retry-after"), now) })
    } else {
      pacer.done({ slowDown: false })
    }
    budget = budgetOf(response.headers, now) ?? budget
    return response
  }

  async function request(method: string, path: string, params: Params, payload: unknown, priority: Priority) {
    let target = url(path, params)
    const body = payload === undefined ? undefined : JSON.stringify(payload)
    let redirects = 0
    for (let tries = 1; ; tries++) {
      const response = await attempt(method, target, body, priority)
      const { status } = response
      if (status >= 300 && status < 400) {
        const location = response.headers.get("location")
        const next = location ? new URL(location, target) : null
        // Only within the same server, so the token never goes anywhere else.
        if (!next || next.origin !== options.baseUrl.origin || ++redirects > MAX_REDIRECTS) {
          const where = next ? next.origin : "nowhere"
          throw new TrackerError(
            "bad-reply",
            `${target.origin} redirected to ${where}. Redline only follows redirects on the same server; set the provider's url to where the server lives.`,
            status,
          )
        }
        target = next
        tries--
        continue
      }
      if (status === 429 || status === 503) {
        const wait = retryAfterMs(response.headers.get("retry-after"), Date.now())
        // A 429 was refused before it was done, so even a write can go again.
        const retryable = method === "GET" || status === 429
        if (retryable && tries < MAX_ATTEMPTS && (wait === null || wait <= MAX_PAUSE_MS)) continue
        throw new TrackerError("rate-limited", `${target.host} is busy and asked Redline to slow down. Try again soon.`, status)
      }
      const text = await response.text()
      let json: unknown = null
      if (text.trim() !== "") {
        try {
          json = JSON.parse(text)
        } catch {
          if (response.ok) throw new TrackerError("bad-reply", `${target.host} didn't answer with JSON. Is the URL right?`, status)
        }
      }
      if (response.ok) return json
      if (status === 401) throw new TrackerError("auth", `${target.host} didn't accept the token. ${options.authHint}`, status)
      if (status === 403) throw new TrackerError("forbidden", `You don't have permission for that on ${target.host}.`, status)
      if (status === 404) throw new TrackerError("not-found", `${target.host} has no ${path}, or you can't see it.`, status)
      if (status === 422) {
        const messages = messagesOf(json)
        throw new TrackerError("rejected", messages.length ? messages.join(" ") : "The tracker refused the change.", status)
      }
      throw new TrackerError("server", `${target.host} answered ${status}.`, status)
    }
  }

  function fetchShared(key: string, path: string, params: Params, priority: Priority, keep: (body: unknown) => unknown): Promise<unknown> {
    const running = inFlight.get(key)
    if (running) return running.promise
    const ticket = ++tickets
    // A write may drop this key while the request is out: then don't cache what it changed.
    const mine = () => inFlight.get(key)?.ticket === ticket
    const promise = request("GET", path, params, undefined, priority).then(
      (reply) => {
        const body = keep(reply)
        if (mine()) {
          options.cache.set(key, body)
          inFlight.delete(key)
        }
        return body
      },
      (error: unknown) => {
        if (mine()) inFlight.delete(key)
        throw error
      },
    )
    inFlight.set(key, { ticket, promise })
    return promise
  }

  return {
    async get<T>(path: string, params: Params, get: GetOptions<T>): Promise<Got<T>> {
      const key = cacheKey(path, params)
      const keep = get.keep ?? ((body: unknown) => body)
      const cached = options.cache.get(key)
      const value = cached ? parseSafely(get.parse, cached.body) : undefined
      if (cached && value !== undefined) {
        const fresh = Date.now() - cached.at < get.fresh
        if (fresh) return { value, at: cached.at }
        const notify = get.onUpdate
        if (notify) {
          // Show the stale answer now; the newer one arrives through onUpdate.
          fetchShared(key, path, params, "background", keep)
            .then((body) => {
              lastError = null
              notify(get.parse(body))
            })
            .catch((error: unknown) => {
              lastError = errorText(error)
              onChange()
            })
          return { value, at: cached.at }
        }
      }
      const body = await fetchShared(key, path, params, get.priority ?? "foreground", keep)
      lastError = null
      return { value: get.parse(body), at: Date.now() }
    },

    /** A write. It skips the cache; drop what it changed with `drop`. */
    send(method: "POST" | "PUT" | "DELETE", path: string, payload?: unknown): Promise<unknown> {
      return request(method, path, {}, payload, "foreground")
    },

    /** Forgets cached answers whose path starts with one of `prefixes`. */
    drop(prefixes: readonly string[]): void {
      const dropped = (key: string) => prefixes.some((prefix) => key.startsWith(prefix))
      options.cache.drop(dropped)
      for (const key of [...inFlight.keys()]) if (dropped(key)) inFlight.delete(key)
    },

    url,

    status(): TransportStatus {
      return { pacer: pacer.state(), budget, lastError }
    },
  }
}

function parseSafely<T>(parse: (body: unknown) => T, body: unknown): T | undefined {
  try {
    return parse(body)
  } catch {
    // An answer cached by an older Redline that this one reads differently: ask again.
    return undefined
  }
}

export type Transport = ReturnType<typeof createTransport>
