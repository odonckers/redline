import type { Config } from "../config/config.ts"
import { errorText } from "../core/errors.ts"
import { matchText, parseQuery, type Query } from "../core/query.ts"
import type { Item, ItemDetail, Project, ProviderName, Status } from "../core/types.ts"
import type { Results, Workspace } from "../core/workspace.ts"

export interface Source {
  id: string
  label: string
  /** Null: every ready provider. */
  provider: ProviderName | null
  query: string
}

export type Row =
  | { kind: "source"; source: Source; depth: number }
  | { kind: "heading"; label: string; detail: string }
  | { kind: "group"; label: string }
  | { kind: "problem"; text: string }

export type Pane = "sidebar" | "list" | "detail"

export interface ListState {
  source: Source
  items: Item[]
  /** The next page's cursor for each provider that has more. */
  next: Map<ProviderName, string>
  loading: boolean
  error: string | null
  approximate: boolean
  total: number | null
  at: number | null
  cursor: number
}

export interface DetailState {
  item: Item
  full: ItemDetail | null
  loading: boolean
  error: string | null
  scroll: number
}

export type Prompt = { kind: "filter" | "query" | "command"; value: string }

export type Overlay =
  | { kind: "help"; scroll: number }
  | { kind: "comment"; item: Item; value: string }
  | { kind: "status"; item: Item; options: Status[]; cursor: number }

export interface Message {
  text: string
  tone: "info" | "error"
}

export interface State {
  pane: Pane
  rows: Row[]
  sidebarCursor: number
  list: ListState
  detail: DetailState | null
  /** The `/` filter on the focused pane's rows; empty for none. */
  filters: Record<"sidebar" | "list", string>
  prompt: Prompt | null
  overlay: Overlay | null
  message: Message | null
  /** Comment drafts by item, kept when the comment box is closed. */
  drafts: Map<string, string>
  projects: Map<ProviderName, Project[]>
  savedViews: Map<ProviderName, Source[]>
}

export const MY_WORK: Source = {
  id: "all:mine",
  label: "My work",
  provider: null,
  query: "assignee:me status:open sort:-updated",
}

function providerSources(name: ProviderName): [Source, Source, Source] {
  return [
    { id: `${name}:mine`, label: "Assigned to me", provider: name, query: "assignee:me status:open sort:-updated" },
    { id: `${name}:reported`, label: "Reported by me", provider: name, query: "author:me status:open sort:-updated" },
    { id: `${name}:recent`, label: "Updated this week", provider: name, query: "updated:>=-7d sort:-updated" },
  ]
}

function projectRows(name: ProviderName, projects: readonly Project[]): Row[] {
  const rows: Row[] = []
  const children = new Map<string | null, Project[]>()
  const ids = new Set(projects.map((project) => project.id))
  for (const project of projects) {
    const parent = project.parentId !== null && ids.has(project.parentId) ? project.parentId : null
    children.set(parent, [...(children.get(parent) ?? []), project])
  }
  const walk = (parent: string | null, depth: number): void => {
    for (const project of children.get(parent) ?? []) {
      rows.push({
        kind: "source",
        depth,
        source: { id: `${name}:project:${project.id}`, label: project.name, provider: name, query: `project:${project.key} status:open` },
      })
      walk(project.id, depth + 1)
    }
  }
  walk(null, 0)
  return rows
}

export function itemKey(item: Item): string {
  return `${item.provider}:${item.id}`
}

const SORT_KEYS = {
  updated: (item: Item) => item.updated,
  created: (item: Item) => item.created,
  due: (item: Item) => item.due ?? "9999",
  priority: (item: Item) => String(item.priority?.rank ?? -1).padStart(6, "0"),
  id: (item: Item) => item.id.padStart(12, "0"),
} as const

/** Items from several providers in the query's order: newest update first by default. */
export function sortItems(items: Item[], query: Query): Item[] {
  const field = query.sort?.field ?? "updated"
  const desc = query.sort ? query.sort.desc : true
  const key = SORT_KEYS[field]
  return [...items].sort((a, b) => {
    const x = key(a)
    const y = key(b)
    return x === y ? 0 : (x < y) !== desc ? -1 : 1
  })
}

/**
 * Everything the screen shows, and what changes it. Drawing reads it; keys
 * and answers from trackers change it and call `redraw`.
 */
export function createStore(config: Config, workspace: Workspace, redraw: () => void) {
  let generation = 0
  const initial =
    config.views.length > 0 || workspace.slots.filter((slot) => slot.ready).length > 1
      ? MY_WORK
      : providerSources(config.defaultProvider)[0]

  const state: State = {
    pane: "list",
    rows: [],
    sidebarCursor: 0,
    list: emptyList(initial),
    detail: null,
    filters: { sidebar: "", list: "" },
    prompt: null,
    overlay: null,
    message: null,
    drafts: new Map(),
    projects: new Map(),
    savedViews: new Map(),
  }

  function emptyList(source: Source): ListState {
    return { source, items: [], next: new Map(), loading: false, error: null, approximate: false, total: null, at: null, cursor: 0 }
  }

  function buildRows(): void {
    const rows: Row[] = [{ kind: "source", source: MY_WORK, depth: 0 }]
    config.views.forEach((view, index) => {
      rows.push({ kind: "source", depth: 0, source: { id: `view:${index}`, label: view.name, provider: view.provider, query: view.query } })
    })
    for (const slot of workspace.slots) {
      rows.push({ kind: "heading", label: slot.name, detail: slot.config.url.host })
      if (!slot.ready) {
        rows.push({ kind: "problem", text: slot.problem })
        continue
      }
      for (const source of providerSources(slot.name)) rows.push({ kind: "source", source, depth: 0 })
      const saved = state.savedViews.get(slot.name) ?? []
      if (saved.length > 0) rows.push({ kind: "group", label: "Saved queries" })
      for (const source of saved) rows.push({ kind: "source", source, depth: 0 })
      const projects = state.projects.get(slot.name) ?? []
      if (projects.length > 0) rows.push({ kind: "group", label: "Projects" })
      rows.push(...projectRows(slot.name, projects))
    }
    const selected = visibleRows()[state.sidebarCursor]
    const keep = selected?.kind === "source" ? selected.source.id : state.list.source.id
    state.rows = rows
    const again = visibleRows().findIndex((row) => row.kind === "source" && row.source.id === keep)
    state.sidebarCursor = again >= 0 ? again : Math.min(state.sidebarCursor, Math.max(0, visibleRows().length - 1))
  }

  function say(text: string, tone: Message["tone"] = "info"): void {
    state.message = { text, tone }
    redraw()
  }

  function readyNames(source: Source): ProviderName[] {
    return workspace.slots
      .filter((slot) => slot.ready && (source.provider === null || slot.name === source.provider))
      .map((slot) => slot.name)
  }

  function merge(list: ListState, results: [ProviderName, Results][], query: Query, append: boolean): void {
    const fresh = results.flatMap(([, result]) => result.items)
    const keys = new Set(fresh.map(itemKey))
    const kept = append ? list.items : list.items.filter((item) => !results.some(([name]) => name === item.provider))
    list.items = sortItems([...kept.filter((item) => !keys.has(itemKey(item))), ...fresh], query)
    for (const [name, result] of results) {
      if (result.next === null) list.next.delete(name)
      else list.next.set(name, result.next)
      list.approximate ||= result.approximate
    }
    const totals = results.map(([, result]) => result.total)
    list.total = !append && results.length > 0 && totals.every((total) => total !== null)
      ? totals.reduce<number>((sum, total) => sum + (total ?? 0), 0)
      : append ? list.total : null
    list.at = Math.min(...results.map(([, result]) => result.at))
  }

  async function load(source: Source, options: { reload?: boolean; append?: boolean } = {}): Promise<void> {
    const parsed = parseQuery(source.query)
    if (!parsed.ok) {
      say(parsed.error, "error")
      return
    }
    const mine = options.append ? generation : ++generation
    if (!options.append) {
      const keep = state.list.source.id === source.id ? state.list.cursor : 0
      state.list = emptyList(source)
      state.list.cursor = keep
    }
    const list = state.list
    const names = options.append ? [...list.next.keys()] : readyNames(source)
    if (names.length === 0) {
      list.error = source.provider === null ? "No provider is ready. Check `redline config check`." : `${source.provider} isn't ready.`
      redraw()
      return
    }
    list.loading = true
    list.error = null
    redraw()
    const settled = await Promise.allSettled(
      names.map(async (name): Promise<[ProviderName, Results]> => {
        const cursor = options.append ? (list.next.get(name) ?? null) : null
        const results = await workspace.search(name, parsed.query, cursor, {
          ...(options.reload ? { reload: true } : {}),
          ...(cursor === null
            ? {
                onUpdate: (newer: Results) => {
                  if (mine !== generation || state.list !== list) return
                  merge(list, [[name, newer]], parsed.query, false)
                  redraw()
                },
              }
            : {}),
        })
        return [name, results]
      }),
    )
    if (mine !== generation || state.list !== list) return
    const done = settled.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : []))
    const failures = settled.flatMap((outcome, index) => (outcome.status === "rejected" ? [`${names[index]}: ${errorText(outcome.reason)}`] : []))
    merge(list, done, parsed.query, options.append ?? false)
    list.loading = false
    list.error = failures.length > 0 ? failures.join("  ") : null
    list.cursor = Math.min(list.cursor, Math.max(0, visibleItems().length - 1))
    redraw()
  }

  function visibleItems(): Item[] {
    const filter = state.filters.list
    return filter ? state.list.items.filter((item) => matchText(filter, item)) : state.list.items
  }

  function visibleRows(): Row[] {
    const filter = state.filters.sidebar.toLowerCase()
    if (!filter) return state.rows
    return state.rows.filter((row) => row.kind === "source" && row.source.label.toLowerCase().includes(filter))
  }

  async function loadSidebar(): Promise<void> {
    buildRows()
    await Promise.all(
      workspace.slots.map(async (slot) => {
        if (!slot.ready) return
        const [projects, saved] = await Promise.allSettled([slot.provider.projects(), slot.provider.savedViews()])
        if (projects.status === "fulfilled") state.projects.set(slot.name, projects.value)
        else say(`${slot.name}: ${errorText(projects.reason)}`, "error")
        if (saved.status === "fulfilled") {
          state.savedViews.set(
            slot.name,
            saved.value.map((view) => ({ id: `${slot.name}:query:${view.id}`, label: view.name, provider: slot.name, query: view.query })),
          )
        }
        buildRows()
        redraw()
      }),
    )
  }

  async function openItem(item: Item, reload = false): Promise<void> {
    const provider = workspace.provider(item.provider)
    if (!provider) return
    const detail: DetailState = { item, full: null, loading: true, error: null, scroll: 0 }
    if (!reload || state.detail === null || itemKey(state.detail.item) !== itemKey(item)) state.detail = detail
    const current = state.detail ?? detail
    current.loading = true
    redraw()
    try {
      current.full = await provider.item(item.id, {
        reload,
        onUpdate: (newer) => {
          if (state.detail === current) {
            current.full = newer
            redraw()
          }
        },
      })
      current.item = current.full
      current.error = null
    } catch (error) {
      current.error = errorText(error)
    }
    current.loading = false
    redraw()
  }

  /** Runs a write, says how it went, then reloads what it changed. */
  async function write(item: Item, doing: string, done: string, run: () => Promise<void>): Promise<void> {
    say(`${doing}…`)
    try {
      await run()
      say(done)
      const detailOpen = state.detail !== null && itemKey(state.detail.item) === itemKey(item)
      await Promise.all([load(state.list.source), detailOpen ? openItem(item) : Promise.resolve()])
    } catch (error) {
      say(errorText(error), "error")
    }
  }

  return {
    state,
    say,
    load,
    loadSidebar,
    visibleItems,
    visibleRows,
    openItem,
    start(): void {
      void loadSidebar()
      void load(state.list.source)
    },
    selectedItem(): Item | null {
      if (state.pane === "detail" && state.detail) return state.detail.item
      return visibleItems()[state.list.cursor] ?? null
    },
    loadMore(): void {
      if (!state.list.loading && state.list.next.size > 0 && !state.filters.list) void load(state.list.source, { append: true })
    },
    reload(): void {
      if (state.pane === "detail" && state.detail) void openItem(state.detail.item, true)
      else void load(state.list.source, { reload: true })
    },
    comment(item: Item, body: string): Promise<void> {
      const provider = workspace.provider(item.provider)
      if (!provider) return Promise.resolve()
      return write(item, "Sending the comment", `Commented on ${item.ref}.`, async () => {
        await provider.comment(item.id, body)
        state.drafts.delete(itemKey(item))
      })
    },
    async chooseStatus(item: Item): Promise<void> {
      const provider = workspace.provider(item.provider)
      if (!provider) return
      say("Asking which statuses it can move to…")
      try {
        const options = (await provider.transitions(item.id)).filter((status) => status.id !== item.status.id)
        if (options.length === 0) return say(`${item.ref} can't move to another status, or you can't move it.`)
        state.message = null
        state.overlay = { kind: "status", item, options, cursor: 0 }
        redraw()
      } catch (error) {
        say(errorText(error), "error")
      }
    },
    setStatus(item: Item, status: Status): Promise<void> {
      const provider = workspace.provider(item.provider)
      if (!provider) return Promise.resolve()
      return write(item, `Moving ${item.ref} to ${status.name}`, `${item.ref} is ${status.name}.`, () => provider.setStatus(item.id, status.id))
    },
    async assignMe(item: Item): Promise<void> {
      const provider = workspace.provider(item.provider)
      if (!provider) return
      try {
        const me = await provider.me()
        if (item.assignee?.id === me.id) return say(`${item.ref} is already yours.`)
        await write(item, `Assigning ${item.ref} to you`, `${item.ref} is assigned to you.`, () => provider.assign(item.id, me.id))
      } catch (error) {
        say(errorText(error), "error")
      }
    },
    clearCache(): void {
      for (const slot of workspace.slots) if (slot.ready) slot.provider.clearCache()
      say("Cleared the cache.")
    },
    sourceFor(query: string): Source {
      return { id: `query:${query}`, label: query, provider: state.list.source.provider, query }
    },
  }
}

export type Store = ReturnType<typeof createStore>
