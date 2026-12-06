import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { parseConfig } from "../src/config/config.ts"
import { parseQuery } from "../src/core/query.ts"
import type { ProviderName } from "../src/core/types.ts"
import { createWorkspace } from "../src/core/workspace.ts"
import { fakeRedmine, issues } from "./support/fake-redmine.ts"

function setup(source = "") {
  const fake = fakeRedmine()
  const loaded = parseConfig(`[providers.work]\nurl = "https://redmine.test"\n${source}`, "c", { REDLINE_WORK_TOKEN: "secret" })
  assert.ok(loaded.ok, loaded.ok ? "" : loaded.errors.join())
  const workspace = createWorkspace(loaded.config, { cacheDir: null, fetch: fake.fetch })
  return { fake, workspace, name: "work" as ProviderName }
}

function query(source: string) {
  const parsed = parseQuery(source, new Date("2026-12-06T12:00:00Z"))
  assert.ok(parsed.ok)
  return parsed.query
}

describe("redmine provider", () => {
  test("runs filters on the server as Redmine issue filters", async () => {
    const { fake, workspace, name } = setup()
    const results = await workspace.search(name, query("assignee:me status:open kind:bug login sort:-priority"), null)
    const issues = fake.requests.find((request) => request.url.pathname === "/issues.json")
    assert.ok(issues)
    const params = issues.url.searchParams
    assert.deepEqual(params.getAll("f[]"), ["assigned_to_id", "status_id", "tracker_id", "any_searchable"])
    assert.equal(params.get("op[status_id]"), "=")
    assert.deepEqual(params.getAll("v[status_id][]"), ["1", "2"])
    assert.deepEqual(params.getAll("v[tracker_id][]"), ["1"])
    assert.equal(params.get("v[any_searchable][]"), "login")
    assert.equal(params.get("sort"), "priority:desc")
    assert.equal(issues.headers.get("x-redmine-api-key"), "secret")
    assert.equal(results.approximate, false)
  })

  test("maps issues to items, with kinds and status categories", async () => {
    const { workspace, name } = setup(`[providers.work.kinds]\nFeature = "story"`)
    const results = await workspace.search(name, query("status:any"), null)
    const closed = results.items.find((item) => item.id === "120")
    assert.equal(closed?.status.category, "done")
    assert.equal(closed?.kind, "bug")
    assert.equal(results.items.find((item) => item.id === "119")?.kind, "story")
    assert.equal(closed?.url, "https://redmine.test/issues/120")
  })

  test("pages with offsets until the last page", async () => {
    const { workspace, name } = setup()
    const first = await workspace.search(name, query("status:any"), null)
    assert.equal(first.items.length, 50)
    assert.equal(first.total, 120)
    const second = await workspace.search(name, query("status:any"), first.next)
    const third = await workspace.search(name, query("status:any"), second.next)
    assert.equal(third.items.length, 20)
    assert.equal(third.next, null)
  })

  test("applies terms Redmine can't run to the page, and says so", async () => {
    const { workspace, name } = setup()
    const results = await workspace.search(name, query("assignee:dana milestone:Later"), null)
    assert.equal(results.approximate, true)
    assert.equal(results.total, null)
    assert.equal(results.items.length, 0)
  })

  test("resolves projects by identifier", async () => {
    const { fake, workspace, name } = setup()
    await workspace.search(name, query("project:mobile"), null)
    const issues = fake.requests.find((request) => request.url.pathname === "/issues.json")
    assert.equal(issues?.url.searchParams.get("project_id"), "3")
  })

  test("reads the catalog once, then from the cache", async () => {
    const { fake, workspace, name } = setup()
    await workspace.search(name, query("status:open"), null)
    await workspace.search(name, query("status:closed"), null)
    const catalog = fake.requests.filter((request) => request.url.pathname === "/trackers.json")
    assert.equal(catalog.length, 1)
  })

  test("comments, then forgets the cached item so it reloads", async () => {
    const { fake, workspace, name } = setup()
    const provider = workspace.provider(name)
    assert.ok(provider)
    await provider.item("3")
    await provider.comment("3", "On it.")
    const reloaded = await provider.item("3")
    assert.deepEqual(reloaded.comments.map((comment) => comment.body), ["On it."])
    const put = fake.requests.find((request) => request.method === "PUT")
    assert.deepEqual(put?.body, { issue: { notes: "On it." } })
  })

  test("counts a status as open or closed by the statuses table", async () => {
    const { fake, workspace, name } = setup(`[providers.work.statuses]\n"In Progress" = "done"`)
    await workspace.search(name, query("status:open"), null)
    const issues = fake.requests.find((request) => request.url.pathname === "/issues.json")
    assert.deepEqual(issues?.url.searchParams.getAll("v[status_id][]"), ["1"])
  })

  test("runs -parent on the page, since Redmine can't negate it", async () => {
    const { fake, workspace, name } = setup()
    const results = await workspace.search(name, query("-parent:3"), null)
    const issues = fake.requests.find((request) => request.url.pathname === "/issues.json")
    assert.equal(issues?.url.searchParams.getAll("f[]").includes("parent_id"), false)
    assert.equal(results.approximate, true)
  })

  test("never writes the API key to the cache", async () => {
    const dir = mkdtempSync(join(tmpdir(), "redline-"))
    try {
      const fake = fakeRedmine()
      const loaded = parseConfig(`[providers.work]\nurl = "https://redmine.test"`, "c", { REDLINE_WORK_TOKEN: "secret" })
      assert.ok(loaded.ok)
      const workspace = createWorkspace(loaded.config, { cacheDir: dir, fetch: fake.fetch })
      await workspace.search("work" as ProviderName, query("assignee:me"), null)
      const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
      assert.ok(files.length > 0)
      for (const file of files) {
        assert.equal(readFileSync(join(file.parentPath, file.name), "utf8").includes("api_key"), false)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("keeps a separate cache for each account on a server", async () => {
    const dir = mkdtempSync(join(tmpdir(), "redline-"))
    try {
      const folders = []
      for (const token of ["one", "two"]) {
        const loaded = parseConfig(`[providers.work]\nurl = "https://redmine.test"`, "c", { REDLINE_WORK_TOKEN: token })
        assert.ok(loaded.ok)
        const workspace = createWorkspace(loaded.config, { cacheDir: dir, fetch: fakeRedmine(issues(5), token).fetch })
        await workspace.search("work" as ProviderName, query("status:any"), null)
        folders.push(...readdirSync(dir))
      }
      assert.equal(new Set(folders).size, 2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("waits out a rate limit and carries on", async () => {
    const { fake, workspace, name } = setup(`[providers.work.limits]\nper_minute = 1200`)
    fake.throttle(2, "0")
    const results = await workspace.search(name, query("status:open"), null)
    assert.ok(results.items.length > 0)
    assert.ok(fake.requests.filter((request) => request.url.pathname === "/issues.json").length >= 1)
  })
})
