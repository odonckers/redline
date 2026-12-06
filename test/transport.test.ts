import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { createCache } from "../src/core/cache.ts"
import { TrackerError } from "../src/core/errors.ts"
import { createPacer } from "../src/core/pacer.ts"
import { budgetOf, cacheKey, createTransport } from "../src/core/transport.ts"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function transportWith(fetch: typeof globalThis.fetch, perMinute = 6000) {
  return createTransport({
    baseUrl: new URL("https://tracker.test/redmine"),
    headers: { "X-Key": "secret" },
    limits: { atOnce: 2, perMinute },
    cache: createCache(null, () => {}),
    authHint: "Check FAKE_TOKEN.",
    fetch,
  })
}

function respond(...replies: (() => Response)[]): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = []
  return {
    urls,
    fetch: (async (input: string | URL | Request) => {
      urls.push(String(input))
      const next = replies.shift()
      if (!next) throw new Error("No more replies")
      return next()
    }) as typeof fetch,
  }
}

const ok = (body: unknown, headers: Record<string, string> = {}) => () => Response.json(body, { headers })

describe("pacer", () => {
  test("keeps at most atOnce requests in flight and serves the foreground first", async () => {
    const pacer = createPacer({ atOnce: 1, perMinute: 6000 })
    const order: string[] = []
    await pacer.acquire("background")
    const background = pacer.acquire("background").then(() => order.push("background"))
    const foreground = pacer.acquire("foreground").then(() => order.push("foreground"))
    await wait(20)
    assert.deepEqual(order, [])
    assert.equal(pacer.state().queued, 2)
    pacer.done({ slowDown: false })
    await foreground
    pacer.done({ slowDown: false })
    await background
    assert.deepEqual(order, ["foreground", "background"])
  })

  test("pauses every request for Retry-After when told to slow down", async () => {
    let now = 1_000
    const pacer = createPacer({ atOnce: 4, perMinute: 6000 }, () => {}, { now: () => now, random: () => 0.5 })
    await pacer.acquire("foreground")
    pacer.done({ slowDown: true, retryAfterMs: 5_000 })
    assert.equal(pacer.state().pausedUntil, 6_000)
    now = 7_000
    assert.equal(pacer.state().pausedUntil, 0)
  })
})

describe("transport", () => {
  test("retries a 429 after Retry-After, then answers", async () => {
    const { fetch, urls } = respond(() => new Response(null, { status: 429, headers: { "retry-after": "0" } }), ok({ fine: true }))
    const transport = transportWith(fetch)
    const got = await transport.get("issues.json", { limit: 5 }, { fresh: 0, parse: (body) => body })
    assert.deepEqual(got.value, { fine: true })
    assert.equal(urls.length, 2)
    assert.equal(urls[0], "https://tracker.test/redmine/issues.json?limit=5")
  })

  test("gives up on a long Retry-After with a rate-limited error", async () => {
    const { fetch } = respond(() => new Response(null, { status: 429, headers: { "retry-after": "3600" } }))
    await assert.rejects(transportWith(fetch).get("x.json", {}, { fresh: 0, parse: (b) => b }), (error: unknown) => {
      return error instanceof TrackerError && error.kind === "rate-limited"
    })
  })

  test("names the token variable when the tracker refuses it", async () => {
    const { fetch } = respond(() => new Response(null, { status: 401 }))
    await assert.rejects(transportWith(fetch).get("x.json", {}, { fresh: 0, parse: (b) => b }), /FAKE_TOKEN/)
  })

  test("never follows a redirect to another host", async () => {
    const { fetch, urls } = respond(() => new Response(null, { status: 302, headers: { location: "https://evil.test/steal" } }))
    await assert.rejects(transportWith(fetch).get("x.json", {}, { fresh: 0, parse: (b) => b }), /evil\.test/)
    assert.equal(urls.length, 1)
  })

  test("follows a redirect on the same server", async () => {
    const { fetch, urls } = respond(() => new Response(null, { status: 301, headers: { location: "/redmine/y.json" } }), ok({ y: 1 }))
    const got = await transportWith(fetch).get("x.json", {}, { fresh: 0, parse: (b) => b })
    assert.deepEqual(got.value, { y: 1 })
    assert.equal(urls[1], "https://tracker.test/redmine/y.json")
  })

  test("uses a fresh answer without asking, and refreshes a stale one in the background", async () => {
    const { fetch, urls } = respond(ok({ n: 1 }), ok({ n: 2 }))
    const transport = transportWith(fetch)
    const parse = (body: unknown) => (body as { n: number }).n
    assert.equal((await transport.get("a.json", {}, { fresh: 60_000, parse })).value, 1)
    assert.equal((await transport.get("a.json", {}, { fresh: 60_000, parse })).value, 1)
    assert.equal(urls.length, 1)
    const updated = new Promise<number>((resolve) => {
      void transport.get("a.json", {}, { fresh: 0, parse, onUpdate: resolve }).then((got) => assert.equal(got.value, 1))
    })
    assert.equal(await updated, 2)
    assert.equal(urls.length, 2)
  })

  test("keeps the stale answer when the background refresh fails", async () => {
    const { fetch, urls } = respond(ok({ n: 1 }), () => {
      throw new TypeError("offline")
    })
    const transport = transportWith(fetch)
    const parse = (body: unknown) => (body as { n: number }).n
    await transport.get("a.json", {}, { fresh: 60_000, parse })
    let updates = 0
    const got = await transport.get("a.json", {}, { fresh: 0, parse, onUpdate: () => updates++ })
    assert.equal(got.value, 1)
    await wait(50)
    assert.equal(urls.length, 2)
    assert.equal(updates, 0)
  })

  test("caches only what keep returns", async () => {
    const { fetch, urls } = respond(ok({ user: { id: 1, api_key: "k" } }))
    const transport = transportWith(fetch)
    const keep = (body: unknown) => ({ id: (body as { user: { id: number } }).user.id })
    const first = await transport.get("me.json", {}, { fresh: 60_000, parse: (x) => x, keep })
    const again = await transport.get("me.json", {}, { fresh: 60_000, parse: (x) => x, keep })
    assert.deepEqual(first.value, { id: 1 })
    assert.deepEqual(again.value, { id: 1 })
    assert.equal(urls.length, 1)
  })

  test("asks again after a drop, even while the old request is in flight", async () => {
    let release = () => {}
    const urls: string[] = []
    const fetch = (async (input: string | URL | Request) => {
      const n = urls.push(String(input))
      if (n === 1) await new Promise<void>((resolve) => (release = resolve))
      return Response.json({ n })
    }) as typeof globalThis.fetch
    const transport = transportWith(fetch)
    const parse = (body: unknown) => (body as { n: number }).n
    const old = transport.get("a.json", {}, { fresh: 60_000, parse })
    await wait(10)
    transport.drop([cacheKey("a.json", {})])
    const fresh = transport.get("a.json", {}, { fresh: 60_000, parse })
    await wait(10)
    release()
    assert.equal((await old).value, 1)
    assert.equal((await fresh).value, 2)
    assert.equal((await transport.get("a.json", {}, { fresh: 60_000, parse })).value, 2)
  })

  test("asks once for the same request made twice at the same time", async () => {
    const { fetch, urls } = respond(ok({ n: 1 }))
    const transport = transportWith(fetch)
    const [a, b] = await Promise.all([
      transport.get("a.json", {}, { fresh: 0, parse: (x) => x }),
      transport.get("a.json", {}, { fresh: 0, parse: (x) => x }),
    ])
    assert.deepEqual(a.value, b.value)
    assert.equal(urls.length, 1)
  })

  test("reads the budget a tracker reports", async () => {
    const { fetch } = respond(ok({}, { "x-ratelimit-remaining": "41", "x-ratelimit-reset": "60" }))
    const transport = transportWith(fetch)
    await transport.get("a.json", {}, { fresh: 0, parse: (x) => x })
    assert.equal(transport.status().budget?.remaining, 41)
    assert.equal(budgetOf(new Headers({ "ratelimit-remaining": "x" }), 0), null)
  })

  test("builds the same cache key whatever the parameter order", () => {
    assert.equal(cacheKey("i.json", { b: "2", a: ["x", "y"] }), cacheKey("i.json", { a: ["x", "y"], b: "2" }))
    assert.equal(cacheKey("i.json", { a: undefined }), "i.json")
  })
})
