import { spawn } from "node:child_process"
import { type AppOptions, type Frame, type Key, runApp } from "tui"
import type { Config } from "../config/config.ts"
import type { Paths } from "../config/xdg.ts"
import { createWorkspace, type Workspace } from "../core/workspace.ts"
import { type Action, createKeymap, keyName } from "./keymap.ts"
import { createStore, itemKey, type Store } from "./state.ts"
import { createView, type View } from "./view.ts"

/** The command that opens a URL in the browser, per platform. */
function opener(url: string): [string, string[]] {
  if (process.platform === "darwin") return ["open", [url]]
  if (process.platform === "win32") return ["cmd", ["/c", "start", "", url]]
  return ["xdg-open", [url]]
}

export interface Controller {
  /** Handles a key nothing focused took. True when it did something. */
  keys: (key: Key, frame: Frame) => boolean
  draw: (frame: Frame) => void
  store: Store
  view: View
}

/**
 * The app minus the terminal: keys in, frames out. `runTui` gives it a
 * terminal; tests give it `createTestApp`.
 */
export function createController(workspace: Workspace, config: Config, redraw: () => void, quit: () => void): Controller {
  const store = createStore(config, workspace, redraw)
  const view = createView(store, workspace)
  const keymap = createKeymap()
  const { state } = store

  function moveList(delta: number): void {
    const items = store.visibleItems()
    if (items.length === 0) return
    state.list.cursor = Math.max(0, Math.min(items.length - 1, state.list.cursor + delta))
    if (state.list.cursor >= items.length - 10) store.loadMore()
  }

  function moveSidebar(delta: number): void {
    const rows = store.visibleRows()
    if (rows.length === 0) return
    let next = Math.max(0, Math.min(rows.length - 1, state.sidebarCursor + delta))
    // Skip headings and notes: only sources can be picked.
    const step = delta >= 0 ? 1 : -1
    while (rows[next] && rows[next]?.kind !== "source" && next + step >= 0 && next + step < rows.length) next += step
    if (rows[next]?.kind === "source") state.sidebarCursor = next
  }

  function move(delta: number): void {
    if (state.pane === "sidebar") moveSidebar(delta)
    else if (state.pane === "list") moveList(delta)
    else if (state.detail) state.detail.scroll = Math.max(0, state.detail.scroll + delta)
  }

  function pageSize(): number {
    if (state.pane === "detail") return Math.max(1, Math.floor(view.viewport.detailRows / 2))
    return Math.max(1, Math.floor(view.viewport.listRows / 2))
  }

  function openBrowser(url: string): void {
    const [command, args] = opener(url)
    const child = spawn(command, args, { stdio: "ignore", detached: true })
    child.on("error", () => store.say(`Couldn't open a browser. The link is ${url}`, "error"))
    child.unref()
  }

  function openUnderCursor(): void {
    if (state.pane === "sidebar") {
      const row = store.visibleRows()[state.sidebarCursor]
      if (row?.kind !== "source") return
      state.filters.list = ""
      void store.load(row.source)
      state.pane = "list"
      return
    }
    const item = store.selectedItem()
    if (!item) return
    void store.openItem(item)
    state.pane = "detail"
  }

  function runCommand(line: string): void {
    const [name = "", ...rest] = line.trim().split(/\s+/)
    const argument = rest.join(" ")
    switch (name) {
      case "q":
      case "q!":
      case "quit":
        return quit()
      case "help":
        state.overlay = { kind: "help", scroll: 0 }
        return
      case "reload":
        return store.reload()
      case "cache":
        if (argument === "clear") return store.clearCache()
        return store.say("Try :cache clear", "error")
      case "view":
      case "provider": {
        const wanted = argument.toLowerCase()
        const rows = store.state.rows
        const found = rows.find((row) => {
          if (row.kind !== "source") return false
          if (name === "provider") return row.source.id === `${wanted}:mine`
          return row.source.label.toLowerCase() === wanted || row.source.label.toLowerCase().startsWith(wanted)
        })
        if (found?.kind !== "source") return store.say(`There's no ${name} called "${argument}".`, "error")
        state.filters.sidebar = ""
        state.sidebarCursor = rows.indexOf(found)
        void store.load(found.source)
        state.pane = "list"
        return
      }
      case "open": {
        const id = argument.replace(/^#/, "")
        if (!/^\d+$/.test(id)) return store.say("Try :open 123", "error")
        void store.load(store.sourceFor(`id:${id}`)).then(() => {
          const item = store.visibleItems()[0]
          if (!item) return store.say(`Couldn't find #${id}.`, "error")
          void store.openItem(item)
          state.pane = "detail"
        })
        return
      }
      default:
        store.say(`Redline doesn't know :${name}. Press ? for the commands.`, "error")
    }
  }

  function submitPrompt(value: string): void {
    const prompt = state.prompt
    state.prompt = null
    if (!prompt) return
    if (prompt.kind === "command") runCommand(value)
    else if (prompt.kind === "query" && value.trim()) {
      state.filters.list = ""
      void store.load(store.sourceFor(value.trim()))
      state.pane = "list"
    }
    redraw()
  }

  function act(action: Action, count: number): void {
    switch (action) {
      case "down":
        return move(count)
      case "up":
        return move(-count)
      case "halfDown":
        return move(pageSize() * count)
      case "halfUp":
        return move(-pageSize() * count)
      case "top":
        return move(-1e9)
      case "bottom":
        return move(1e9)
      case "left":
        state.pane = state.pane === "detail" ? "list" : "sidebar"
        return
      case "right":
        state.pane = state.pane === "sidebar" ? "list" : state.detail ? "detail" : "list"
        return
      case "open":
        return openUnderCursor()
      case "back":
        if (state.pane === "detail") {
          state.detail = null
          state.pane = "list"
        } else if (state.filters[state.pane]) {
          state.filters[state.pane] = ""
        } else if (state.pane === "list") {
          state.pane = "sidebar"
        }
        return
      case "filter": {
        const pane = state.pane === "sidebar" ? "sidebar" : "list"
        if (state.pane === "detail") state.pane = "list"
        state.prompt = { kind: "filter", value: state.filters[pane] }
        return
      }
      case "query":
        state.prompt = { kind: "query", value: state.list.source.query }
        return
      case "command":
        state.prompt = { kind: "command", value: "" }
        return
      case "reload":
        return store.reload()
      case "help":
        state.overlay = { kind: "help", scroll: 0 }
        return
      case "quit":
        return quit()
    }
    const item = state.pane === "sidebar" ? null : store.selectedItem()
    if (!item) return store.say("Pick an item first.")
    switch (action) {
      case "comment":
        state.overlay = { kind: "comment", item, value: state.drafts.get(itemKey(item)) ?? "" }
        return
      case "status":
        return void store.chooseStatus(item)
      case "assignMe":
        return void store.assignMe(item)
      case "browser":
        return openBrowser(item.url)
      case "copy":
        copy(item.url)
        return store.say(`Copied ${item.url}`)
    }
  }

  let copy: (value: string) => void = () => {}

  function overlayKeys(key: Key): boolean {
    const overlay = state.overlay
    if (!overlay) return false
    const name = keyName(key)
    if (overlay.kind === "comment") {
      if (name === "ctrl+s") {
        const body = overlay.value.trim()
        state.overlay = null
        if (body) void store.comment(overlay.item, body)
        return true
      }
      if (name === "escape") {
        if (overlay.value.trim()) state.drafts.set(itemKey(overlay.item), overlay.value)
        else state.drafts.delete(itemKey(overlay.item))
        state.overlay = null
        if (overlay.value.trim()) store.say("Kept your draft. Press c to go back to it.")
      }
      return true
    }
    if (overlay.kind === "help") {
      if (name === "j" || name === "down") overlay.scroll++
      else if (name === "k" || name === "up") overlay.scroll = Math.max(0, overlay.scroll - 1)
      else if (name === "escape" || name === "q" || name === "?" || name === "enter") state.overlay = null
      return true
    }
    if (name === "j" || name === "down") overlay.cursor = Math.min(overlay.options.length - 1, overlay.cursor + 1)
    else if (name === "k" || name === "up") overlay.cursor = Math.max(0, overlay.cursor - 1)
    else if (name === "escape" || name === "q") state.overlay = null
    else if (name === "enter") {
      const status = overlay.options[overlay.cursor]
      state.overlay = null
      if (status) void store.setStatus(overlay.item, status)
    }
    return true
  }

  return {
    store,
    view,
    keys(key: Key, frame: Frame): boolean {
      copy = frame.copy
      if (key.event === "release") return false
      if (overlayKeys(key)) return true
      if (state.prompt) {
        if (keyName(key) === "escape") {
          if (state.prompt.kind === "filter") state.filters[state.pane === "sidebar" ? "sidebar" : "list"] = ""
          state.prompt = null
          return true
        }
        return false
      }
      state.message = null
      const resolved = keymap.press(keyName(key))
      if (resolved.kind === "action") act(resolved.action, resolved.count)
      return resolved.kind !== "none"
    },
    draw(frame: Frame): void {
      copy = frame.copy
      view.draw(frame, keymap.pending(), submitPrompt)
    },
  }
}

export async function runTui(config: Config, paths: Paths, extra: Partial<AppOptions> = {}): Promise<void> {
  let redraw = () => {}
  const workspace = createWorkspace(config, {
    cacheDir: paths.cache,
    onChange: () => redraw(),
    onWarning: (message) => controller.store.say(message, "error"),
  })
  let stop = () => {}
  const controller = createController(workspace, config, () => redraw(), () => stop())
  const app = runApp({
    view: (frame) => controller.draw(frame),
    keys: (key, frame) => controller.keys(key, frame),
    ...extra,
  })
  redraw = app.redraw
  stop = app.stop
  controller.store.start()
  await app.done()
}
