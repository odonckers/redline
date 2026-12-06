// Runs against a real Redmine when REDLINE_TEST_URL and REDLINE_TEST_KEY are set:
//   docker compose -f dev/redmine/compose.yaml up -d && dev/redmine/seed.sh
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { parseConfig } from "../src/config/config.ts"
import { parseQuery } from "../src/core/query.ts"
import type { ProviderName } from "../src/core/types.ts"
import { createWorkspace } from "../src/core/workspace.ts"

const url = process.env.REDLINE_TEST_URL
const key = process.env.REDLINE_TEST_KEY

describe("live redmine", { skip: !url || !key ? "set REDLINE_TEST_URL and REDLINE_TEST_KEY" : false }, () => {
  const loaded = parseConfig(`[providers.live]\nurl = "${url}"\n[providers.live.limits]\nper_minute = 600`, "c", { REDLINE_LIVE_TOKEN: key })
  assert.ok(loaded.ok)
  const workspace = createWorkspace(loaded.config, { cacheDir: null })
  const name = "live" as ProviderName
  const provider = workspace.provider(name)
  assert.ok(provider)
  const run = (source: string) => {
    const parsed = parseQuery(source)
    assert.ok(parsed.ok)
    return workspace.search(name, parsed.query, null)
  }

  test("signs in and lists projects", async () => {
    assert.ok((await provider.me()).name)
    assert.ok((await provider.projects()).length > 0)
  })

  test("every server-side filter is accepted and agrees with the items", async () => {
    const mine = await run("assignee:me status:open sort:-updated")
    const me = await provider.me()
    assert.ok(mine.items.length > 0)
    for (const item of mine.items) {
      assert.equal(item.assignee?.id, me.id)
      assert.notEqual(item.status.category, "done")
    }
    for (const source of ["kind:bug", "status:closed", "updated:>-30d", "priority:high", "assignee:none", "-kind:bug", "project:web", "board"]) {
      const results = await run(source)
      assert.equal(results.approximate, false, source)
    }
  })

  test("opens an item with its comments and transitions", async () => {
    const [first] = (await run("status:any sort:id")).items
    assert.ok(first)
    const detail = await provider.item(first.id)
    assert.equal(detail.id, first.id)
    await provider.transitions(first.id)
  })
})
