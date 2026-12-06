import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { createTestApp } from "tui"
import { parseConfig } from "../src/config/config.ts"
import { createWorkspace } from "../src/core/workspace.ts"
import { createController } from "../src/tui/app.ts"
import type { Overlay } from "../src/tui/state.ts"
import { fakeRedmine } from "./support/fake-redmine.ts"

const COLUMNS = 140
const ROWS = 30

async function start(views = "") {
  const fake = fakeRedmine()
  const loaded = parseConfig(`[providers.work]\nurl = "https://redmine.test"\n[providers.work.limits]\nper_minute = 1200\n${views}`, "c", {
    REDLINE_WORK_TOKEN: "secret",
  })
  assert.ok(loaded.ok)
  let quit = false
  let refresh = () => {}
  const workspace = createWorkspace(loaded.config, { cacheDir: null, fetch: fake.fetch, onChange: () => refresh() })
  const controller = createController(workspace, loaded.config, () => refresh(), () => (quit = true))
  const app = createTestApp({ columns: COLUMNS, rows: ROWS, view: (frame) => controller.draw(frame), keys: (key, frame) => controller.keys(key, frame) })
  // A test app draws after input; resizing makes it draw what changed in between.
  refresh = () => {
    app.resize(COLUMNS, ROWS + 1)
    app.resize(COLUMNS, ROWS)
  }
  const started = controller.store.start()
  const settle = async () => {
    for (let i = 0; i < 50 && (controller.store.state.list.loading || controller.store.state.detail?.loading); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
    refresh()
  }
  await started
  refresh()
  const screen = () => app.screen().join("\n")
  return { app, fake, controller, screen, settle, quit: () => quit }
}

describe("tui", () => {
  test("opens on your work, with the sidebar of views and projects", async () => {
    const { screen } = await start()
    const text = screen()
    assert.match(text, /Assigned to me/)
    assert.match(text, /Projects/)
    assert.match(text, /Design/)
    assert.match(text, /#119 /)
    assert.match(text, /NORMAL/)
    assert.doesNotMatch(text, /#120 /, "only open issues assigned to me")
  })

  test("moves with j and k, counts, gg and G", async () => {
    const { app, controller } = await start()
    const cursor = () => controller.store.state.list.cursor
    app.press("j")
    app.press("j")
    assert.equal(cursor(), 2)
    app.press("k")
    assert.equal(cursor(), 1)
    app.type("5j")
    assert.equal(cursor(), 6)
    app.press("down")
    assert.equal(cursor(), 7)
    app.type("gg")
    assert.equal(cursor(), 0)
    app.type("G")
    assert.ok(cursor() > 6)
  })

  test("loads the next page as you near the end", async () => {
    const { app, controller, settle } = await start()
    const before = controller.store.state.list.items.length
    assert.equal(before, 50)
    app.type("G")
    await settle()
    assert.ok(controller.store.state.list.items.length > before)
  })

  test("opens an item with Enter and closes it with Esc", async () => {
    const { app, screen, settle, controller } = await start()
    app.press("enter")
    await settle()
    assert.match(screen(), /The description of 119\./)
    assert.equal(controller.store.state.pane, "detail")
    app.press("escape")
    assert.equal(controller.store.state.detail, null)
  })

  test("filters what's loaded with / and no requests", async () => {
    const { app, screen, fake } = await start()
    const asked = fake.requests.length
    app.press("/")
    app.type("119")
    assert.match(screen(), /INSERT/)
    assert.match(screen(), /#119 /)
    assert.doesNotMatch(screen(), /#117 /)
    app.press("enter")
    assert.match(screen(), /\/119/)
    assert.equal(fake.requests.length, asked)
    app.press("escape")
    assert.match(screen(), /#117 /)
  })

  test("runs a query from the query bar", async () => {
    const { app, screen, settle } = await start()
    app.press("s")
    app.press("ctrl+u")
    app.type("status:any login")
    app.press("enter")
    await settle()
    assert.match(screen(), /about the login page/)
  })

  test("comments with c and Ctrl+S", async () => {
    const { app, fake, settle } = await start()
    app.press("c")
    app.type("Looking now")
    app.press("ctrl+s")
    await settle()
    const put = fake.requests.find((request) => request.method === "PUT")
    assert.deepEqual(put?.body, { issue: { notes: "Looking now" } })
  })

  test("keeps a draft when the comment box closes", async () => {
    const { app, controller } = await start()
    app.press("c")
    app.type("Half a thought")
    app.press("escape")
    assert.equal(controller.store.state.overlay, null)
    app.press("c")
    const current = (): Overlay | null => controller.store.state.overlay
    const overlay = current()
    assert.equal(overlay?.kind === "comment" ? overlay.value : "", "Half a thought")
  })

  test("changes status from the picker", async () => {
    const { app, fake, settle, screen } = await start()
    app.press("t")
    await settle()
    assert.match(screen(), /Move #119 to/)
    app.press("j")
    app.press("enter")
    await settle()
    const put = fake.requests.find((request) => request.method === "PUT")
    assert.deepEqual(put?.body, { issue: { status_id: 5 } })
  })

  test("opens a sidebar view and shows help, then quits", async () => {
    const { app, screen, settle, quit } = await start(`[[views]]\nname = "Features"\nquery = "kind:story"`)
    app.press("h")
    app.type("j")
    app.press("enter")
    await settle()
    assert.match(screen(), /redline\s+Features/)
    app.press("?")
    assert.match(screen(), /Half a page down/)
    app.press("escape")
    app.type(":q")
    app.press("enter")
    assert.ok(quit())
  })
})
