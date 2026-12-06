/**
 * Keeps Redline polite to one tracker. Every request to a provider waits for
 * its pacer:
 *
 * - At most `atOnce` requests are in flight.
 * - New requests start at most `perMinute` a minute on average. A short
 *   burst (`BURST`) may go at once, so opening Redline isn't slow; past it,
 *   requests are evenly spaced.
 * - When the tracker says slow down (429 or 503), every request waits: for
 *   `Retry-After` when the tracker gives one, else a growing, jittered
 *   backoff. The spacing doubles, then shrinks back as requests succeed.
 * - Foreground requests (what a person waits for) go before background ones.
 */

export interface Limits {
  atOnce: number
  perMinute: number
}

export const DEFAULT_LIMITS: Limits = { atOnce: 2, perMinute: 60 }

export type Priority = "foreground" | "background"

/** How a request went, for the pacer. */
export type Outcome = { slowDown: false } | { slowDown: true; retryAfterMs: number | null }

export interface PacerState {
  inFlight: number
  queued: number
  /** When requests may start again after a slow-down; 0 when they may now. */
  pausedUntil: number
}

export interface Clock {
  now: () => number
  random: () => number
}

const MAX_BACKOFF_MS = 60_000
/** The longest every request waits after a slow-down; transport gives up on longer Retry-Afters. */
export const MAX_PAUSE_MS = 120_000
const MAX_INTERVAL_MS = 10_000
const BASE_BACKOFF_MS = 1_000
/** Requests that may start back to back before spacing applies. */
export const BURST = 8

export function clampLimits(limits: Limits): Limits {
  return {
    atOnce: Math.min(8, Math.max(1, Math.round(limits.atOnce))),
    perMinute: Math.min(1200, Math.max(1, Math.round(limits.perMinute))),
  }
}

export function createPacer(
  limits: Limits,
  onChange: () => void = () => {},
  clock: Clock = { now: Date.now, random: Math.random },
) {
  const { atOnce, perMinute } = clampLimits(limits)
  const baseInterval = 60_000 / perMinute
  let interval = baseInterval
  let inFlight = 0
  let tokens = BURST
  let refilledAt = clock.now()
  let pausedUntil = 0
  let slowDowns = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const queue: { priority: Priority; start: () => void }[] = []

  function pump(): void {
    timer = null
    while (queue.length > 0 && inFlight < atOnce) {
      const now = clock.now()
      tokens = Math.min(BURST, tokens + (now - refilledAt) / interval)
      refilledAt = now
      const ready = Math.max(tokens >= 1 ? now : now + (1 - tokens) * interval, pausedUntil)
      if (now < ready) {
        timer = setTimeout(pump, ready - now)
        return
      }
      const urgent = queue.findIndex((waiter) => waiter.priority === "foreground")
      const [waiter] = queue.splice(urgent >= 0 ? urgent : 0, 1)
      if (!waiter) return
      inFlight++
      tokens -= 1
      waiter.start()
    }
    onChange()
  }

  function schedule(): void {
    if (timer === null) pump()
  }

  return {
    /** Resolves when a request may start. Call `done` once it has an answer. */
    acquire(priority: Priority): Promise<void> {
      return new Promise((resolve) => {
        queue.push({ priority, start: resolve })
        schedule()
      })
    },
    done(outcome: Outcome): void {
      inFlight--
      if (outcome.slowDown) {
        slowDowns++
        const backoff = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (slowDowns - 1))
        // Past MAX_PAUSE_MS the request gives up anyway, so later ones shouldn't wait longer than that.
        const wait = Math.min(MAX_PAUSE_MS, outcome.retryAfterMs ?? backoff * (0.7 + clock.random() * 0.6))
        pausedUntil = Math.max(pausedUntil, clock.now() + wait)
        tokens = 0
        interval = Math.min(MAX_INTERVAL_MS, Math.max(interval * 2, baseInterval * 2))
      } else {
        slowDowns = 0
        interval = Math.max(baseInterval, interval * 0.9)
      }
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      schedule()
    },
    state(): PacerState {
      return {
        inFlight,
        queued: queue.length,
        pausedUntil: pausedUntil > clock.now() ? pausedUntil : 0,
      }
    },
  }
}

export type Pacer = ReturnType<typeof createPacer>
