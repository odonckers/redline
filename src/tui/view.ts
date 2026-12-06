import {
  center,
  createMarkdown,
  drawBox,
  drawLines,
  type Frame,
  Input,
  type Line,
  paint,
  type Rect,
  split,
  type StyleInput,
  Textarea,
  text,
  truncate,
  widthOf,
  wrap,
} from "tui"
import { isClosed, type Item, type ItemDetail, type StatusCategory } from "../core/types.ts"
import type { Workspace } from "../core/workspace.ts"
import { ago, secondsUntil, when } from "./format.ts"
import { BINDINGS } from "./keymap.ts"
import { itemKey, type Row, type Store } from "./state.ts"

export const ACCENT: StyleInput = { fg: 1 }
const ACCENT_BADGE: StyleInput = { fg: 15, bg: 1, bold: true }
const MUTED: StyleInput = { dim: true }
const HEADING: StyleInput = { bold: true }
const CURSOR_FOCUSED: StyleInput = { inverse: true }
const CURSOR_BLURRED: StyleInput = { bold: true }
const ERROR: StyleInput = { fg: 1, bold: true }

const CATEGORY: Record<StatusCategory, StyleInput> = {
  backlog: { dim: true },
  todo: {},
  active: { fg: 3 },
  done: { fg: 2 },
  canceled: { dim: true, strikethrough: true },
}

const KIND_MARK = { theme: "◆", epic: "◈", story: "▲", task: "●", bug: "✕" } as const

export const COMMANDS: readonly [string, string][] = [
  [":q", "Quit"],
  [":view <name>", "Open a view or project by name"],
  [":provider <name>", "Open a provider's items"],
  [":open <id>", "Open an item by its number"],
  [":reload", "Reload what's on screen"],
  [":cache clear", "Forget everything cached"],
  [":help", "Show the keys"],
]

/** At most this wide, one pane at a time. */
const NARROW = 90

/** Scroll positions that only drawing needs. */
interface Viewport {
  sidebarTop: number
  listTop: number
  /** Rows of the list last drawn, for half-page moves. */
  listRows: number
  detailRows: number
  detailLines: number
}

export function createView(store: Store, workspace: Workspace) {
  const { state } = store
  const viewport: Viewport = { sidebarTop: 0, listTop: 0, listRows: 10, detailRows: 10, detailLines: 0 }
  let markdown: ReturnType<typeof createMarkdown> | null = null

  function keepInView(cursor: number, top: number, rows: number): number {
    if (cursor < top) return cursor
    if (cursor >= top + rows) return cursor - rows + 1
    return Math.max(0, top)
  }

  function row(frame: Frame, rect: Rect, y: number, value: string, style: StyleInput = {}): void {
    text(frame, rect.x, y, truncate(value, rect.columns), frame.styles.style(style), rect)
  }

  function drawHeader(frame: Frame, rect: Rect): void {
    paint(frame, rect, frame.styles.style({}))
    let x = text(frame, rect.x, rect.y, " redline ", frame.styles.style(ACCENT_BADGE))
    x = text(frame, x + 1, rect.y, truncate(state.list.source.label, Math.max(0, rect.columns - x - 12)), frame.styles.style(HEADING))
    const hint = "? keys "
    text(frame, rect.x + rect.columns - widthOf(hint), rect.y, hint, frame.styles.style(MUTED))
  }

  function drawSidebar(frame: Frame, rect: Rect, focused: boolean): void {
    const rows = store.visibleRows()
    viewport.sidebarTop = keepInView(state.sidebarCursor, viewport.sidebarTop, rect.rows)
    rows.slice(viewport.sidebarTop, viewport.sidebarTop + rect.rows).forEach((entry: Row, index) => {
      const y = rect.y + index
      const selected = viewport.sidebarTop + index === state.sidebarCursor
      if (entry.kind === "heading") {
        const x = text(frame, rect.x + 1, y, truncate(entry.label, rect.columns - 2), frame.styles.style({ ...ACCENT, bold: true }))
        text(frame, x + 1, y, truncate(entry.detail, Math.max(0, rect.x + rect.columns - x - 2)), frame.styles.style(MUTED), rect)
        return
      }
      if (entry.kind === "group") {
        row(frame, rect, y, `  ${entry.label}`, MUTED)
        return
      }
      if (entry.kind === "problem") {
        row(frame, rect, y, `  ! ${entry.text}`, { fg: 3 })
        return
      }
      const active = entry.source.id === state.list.source.id
      const style: StyleInput = selected ? (focused ? CURSOR_FOCUSED : CURSOR_BLURRED) : active ? { bold: true } : {}
      if (selected) paint(frame, { x: rect.x, y, columns: rect.columns, rows: 1 }, frame.styles.style(style))
      const label = `${"  ".repeat(entry.depth)}${active ? "▸" : " "} ${entry.source.label}`
      row(frame, { ...rect, x: rect.x + 1, columns: rect.columns - 1 }, y, label, style)
    })
  }

  function columnsFor(width: number) {
    const ref = 7
    const status = width >= 44 ? 13 : 0
    const who = width >= 84 ? 16 : 0
    const time = 5
    const title = Math.max(10, width - ref - status - who - time - 4)
    return { ref, status, who, time, title }
  }

  function drawItemRow(frame: Frame, rect: Rect, y: number, item: Item, style: StyleInput): void {
    const widths = columnsFor(rect.columns)
    let x = rect.x + 1
    const put = (value: string, width: number, extra: StyleInput = {}) => {
      if (width <= 0) return
      // A focused row is drawn in one inverted colour, so cell colours don't fight it.
      text(frame, x, y, truncate(value, width - 1), frame.styles.style(style.inverse ? style : { ...extra, ...style }), rect)
      x += width
    }
    put(item.ref, widths.ref, MUTED)
    put(KIND_MARK[item.kind], 2, item.kind === "bug" ? { fg: 1 } : MUTED)
    put(item.status.name, widths.status, CATEGORY[item.status.category])
    put(item.title, widths.title, isClosed(item.status.category) ? MUTED : {})
    put(item.assignee?.name ?? "", widths.who, MUTED)
    put(ago(item.updated), widths.time, MUTED)
  }

  function drawList(frame: Frame, rect: Rect, focused: boolean): void {
    const { list } = state
    const items = store.visibleItems()
    const widths = columnsFor(rect.columns)
    const head = ["#".padEnd(widths.ref + 2), widths.status ? "Status".padEnd(widths.status) : "", "Title".padEnd(widths.title), widths.who ? "Assignee".padEnd(widths.who) : "", "Upd"].join("")
    row(frame, { ...rect, x: rect.x + 1, columns: rect.columns - 1 }, rect.y, head, MUTED)
    const body: Rect = { x: rect.x, y: rect.y + 1, columns: rect.columns, rows: Math.max(0, rect.rows - 1) }
    viewport.listRows = body.rows
    if (items.length === 0) {
      const note = list.loading
        ? "Loading…"
        : list.error
          ? list.error
          : state.filters.list
            ? `Nothing loaded matches "${state.filters.list}".`
            : "Nothing here. Press s to query, or pick a view on the left."
      const lines = wrap(note, Math.max(10, body.columns - 4)).slice(0, body.rows)
      lines.forEach((line, index) => row(frame, { ...body, x: body.x + 2 }, body.y + 1 + index, line, list.error && !list.loading ? ERROR : MUTED))
      return
    }
    viewport.listTop = keepInView(list.cursor, viewport.listTop, body.rows)
    items.slice(viewport.listTop, viewport.listTop + body.rows).forEach((item, index) => {
      const y = body.y + index
      const selected = viewport.listTop + index === list.cursor
      const open = state.detail !== null && itemKey(state.detail.item) === itemKey(item)
      const style = selected ? (focused ? CURSOR_FOCUSED : CURSOR_BLURRED) : {}
      if (selected) paint(frame, { x: body.x, y, columns: body.columns, rows: 1 }, frame.styles.style(style))
      if (open) text(frame, body.x, y, "▌", frame.styles.style({ ...ACCENT, ...style }))
      drawItemRow(frame, body, y, item, style)
    })
  }

  function detailLines(frame: Frame, width: number, item: Item, full: ItemDetail | null): Line[] {
    markdown ??= createMarkdown(frame.styles, frame.theme)
    const s = (style: StyleInput) => frame.styles.style(style)
    const lines: Line[] = []
    for (const part of wrap(item.title, width)) lines.push([{ text: part, style: s({ bold: true }) }])
    lines.push([])
    const meta: [string, string, StyleInput][] = [
      ["Status", item.status.name, CATEGORY[item.status.category]],
      ["Kind", item.kindName, {}],
      ["Priority", item.priority?.name ?? "none", {}],
      ["Assignee", item.assignee?.name ?? "nobody", {}],
      ["Milestone", item.milestone?.name ?? "none", {}],
      ["Project", item.project.name, {}],
      ["Author", item.author?.name ?? "", {}],
      ["Updated", when(item.updated), {}],
    ]
    if (item.due) meta.push(["Due", item.due, {}])
    for (const [label, value, style] of meta) {
      lines.push([
        { text: `${label.padEnd(10)}`, style: s(MUTED) },
        { text: truncate(value, Math.max(4, width - 10)), style: s(style) },
      ])
    }
    lines.push([{ text: truncate(item.url, width), style: s({ ...MUTED, underline: true, link: item.url }) }])
    lines.push([])
    if (!full) return lines
    if (full.description.trim()) lines.push(...markdown.lines(full.description, width))
    else lines.push([{ text: "No description.", style: s(MUTED) }])
    if (full.children.length > 0) {
      lines.push([], [{ text: "Sub-items", style: s(HEADING) }])
      for (const child of full.children) {
        lines.push([{ text: truncate(`${child.ref}  ${child.title}`, width), style: s({}) }])
      }
    }
    if (full.comments.length > 0) lines.push([], [{ text: `Activity (${full.comments.length})`, style: s(HEADING) }])
    for (const comment of full.comments) {
      lines.push([])
      lines.push([
        { text: comment.author?.name ?? "Someone", style: s({ bold: true }) },
        { text: `  ${when(comment.at)}`, style: s(MUTED) },
      ])
      for (const change of comment.changes) lines.push([{ text: truncate(`· ${change}`, width), style: s(MUTED) }])
      if (comment.body.trim()) lines.push(...markdown.lines(comment.body, width))
    }
    return lines
  }

  function drawDetail(frame: Frame, rect: Rect, focused: boolean): void {
    const detail = state.detail
    if (!detail) return
    const inner: Rect = { x: rect.x + 1, y: rect.y, columns: Math.max(10, rect.columns - 2), rows: rect.rows }
    const lines = detailLines(frame, inner.columns, detail.item, detail.full)
    if (detail.loading) lines.push([], [{ text: "Loading…", style: frame.styles.style(MUTED) }])
    if (detail.error) lines.push([], [{ text: detail.error, style: frame.styles.style(ERROR) }])
    viewport.detailRows = inner.rows
    viewport.detailLines = lines.length
    detail.scroll = Math.max(0, Math.min(detail.scroll, lines.length - inner.rows))
    drawLines(frame, inner, lines, detail.scroll)
    if (focused && lines.length > inner.rows) {
      const mark = `${Math.round((detail.scroll / Math.max(1, lines.length - inner.rows)) * 100)}%`
      text(frame, rect.x + rect.columns - widthOf(mark) - 1, rect.y + rect.rows - 1, mark, frame.styles.style(MUTED))
    }
  }

  function drawDivider(frame: Frame, x: number, rect: Rect): void {
    for (let y = rect.y; y < rect.y + rect.rows; y++) text(frame, x, y, "│", frame.styles.style(MUTED))
  }

  function networkText(): string {
    const parts: string[] = []
    for (const slot of workspace.slots) {
      if (!slot.ready) continue
      const status = slot.provider.status()
      const bits: string[] = []
      if (status.pacer.pausedUntil) bits.push(`paused ${secondsUntil(status.pacer.pausedUntil)}s`)
      else if (status.pacer.inFlight + status.pacer.queued > 0) bits.push(`↻${status.pacer.inFlight + status.pacer.queued}`)
      if (status.budget) bits.push(`${status.budget.remaining} left`)
      if (status.lastError) bits.push("!")
      if (bits.length) parts.push(`${slot.name} ${bits.join(" ")}`)
    }
    return parts.join("  ")
  }

  function drawStatus(frame: Frame, rect: Rect, pending: string): void {

    const typing = state.prompt !== null || state.overlay?.kind === "comment"
    const mode = typing ? " INSERT " : " NORMAL "
    let x = text(frame, rect.x, rect.y, mode, frame.styles.style(typing ? { fg: 0, bg: 3, bold: true } : ACCENT_BADGE))
    const { list } = state
    const items = store.visibleItems()
    const position = items.length ? `${Math.min(list.cursor + 1, items.length)}/${items.length}` : "0"
    const more = list.next.size > 0 ? "+" : ""
    const total = list.total !== null && list.total !== items.length && !state.filters.list ? ` of ${list.total}` : ""
    const approx = list.approximate ? " ≈" : ""
    const filter = state.filters.list ? `  /${state.filters.list}` : ""
    x = text(frame, x + 1, rect.y, `${position}${more}${total}${approx}${filter}`, frame.styles.style({}))
    if (list.at !== null && !list.loading) x = text(frame, x + 2, rect.y, `as of ${ago(new Date(list.at).toISOString())}`, frame.styles.style(MUTED))
    const right = [pending, networkText()].filter(Boolean).join("  ")
    const rightX = rect.x + rect.columns - widthOf(right) - 1
    if (state.message) {
      const room = Math.max(0, rightX - x - 3)
      text(frame, x + 2, rect.y, truncate(state.message.text, room), frame.styles.style(state.message.tone === "error" ? ERROR : {}))
    }
    if (right) text(frame, rightX, rect.y, right, frame.styles.style(MUTED))
  }

  function drawPrompt(frame: Frame, rect: Rect, onSubmit: (value: string) => void): void {
    const prompt = state.prompt
    if (!prompt) return
    const lead = prompt.kind === "filter" ? "/" : prompt.kind === "command" ? ":" : "query "
    const x = text(frame, rect.x, rect.y, lead, frame.styles.style(ACCENT))
    Input.Root(
      frame,
      {
        id: `prompt-${prompt.kind}`,
        label: prompt.kind,
        value: prompt.value,
        placeholder: prompt.kind === "query" ? "assignee:me status:open kind:bug updated:>-7d  (Enter runs, Esc cancels)" : "",
        onValueChange: (value) => {
          prompt.value = value
          if (prompt.kind === "filter") {
            const pane = state.pane === "sidebar" ? "sidebar" : "list"
            state.filters[pane] = value
            if (pane === "list") state.list.cursor = 0
            else state.sidebarCursor = 0
          }
        },
        onSubmit,
      },
      (root) => Input.Field(root, { x, y: rect.y, columns: Math.max(1, rect.columns - (x - rect.x)), rows: 1 }),
    )
  }

  function box(frame: Frame, columns: number, rows: number, title: string): Rect {
    const outer = center(frame.rect, Math.min(columns, frame.rect.columns - 2), Math.min(rows, frame.rect.rows - 2))
    paint(frame, outer, frame.styles.style({}))
    return drawBox(frame.cells, outer, { border: "rounded", style: frame.styles.style(ACCENT), title: ` ${title} `, titleStyle: frame.styles.style({ bold: true }) })
  }

  function drawOverlay(frame: Frame): void {
    const overlay = state.overlay
    if (!overlay) return
    if (overlay.kind === "help") {
      const inner = box(frame, 64, frame.rect.rows - 2, "Keys")
      const lines: Line[] = []
      const s = (style: StyleInput) => frame.styles.style(style)
      for (const binding of BINDINGS) {
        const keys = binding.keys.map((key) => key.replace(" ", "")).join("  ")
        lines.push([{ text: keys.padEnd(26), style: s(ACCENT) }, { text: binding.help, style: s({}) }])
      }
      lines.push([], [{ text: "Commands", style: s(HEADING) }])
      for (const [command, help] of COMMANDS) lines.push([{ text: command.padEnd(26), style: s(ACCENT) }, { text: help, style: s({}) }])
      lines.push([], [{ text: "Counts repeat moves: 5j. Esc closes this.", style: s(MUTED) }])
      overlay.scroll = Math.max(0, Math.min(overlay.scroll, lines.length - inner.rows))
      drawLines(frame, inset1(inner), lines, overlay.scroll)
      return
    }
    if (overlay.kind === "status") {
      const inner = box(frame, 40, overlay.options.length + 4, `Move ${overlay.item.ref} to`)
      overlay.options.forEach((status, index) => {
        const selected = index === overlay.cursor
        const y = inner.y + 1 + index
        if (selected) paint(frame, { x: inner.x, y, columns: inner.columns, rows: 1 }, frame.styles.style(CURSOR_FOCUSED))
        text(frame, inner.x + 2, y, truncate(status.name, inner.columns - 4), frame.styles.style(selected ? CURSOR_FOCUSED : CATEGORY[status.category]))
      })
      return
    }
    const inner = box(frame, 72, 14, `Comment on ${overlay.item.ref}`)
    const [field, hint] = split(inset1(inner), "rows", [-1, 1])
    if (!field || !hint) return
    Textarea.Root(
      frame,
      {
        id: `comment-${itemKey(overlay.item)}`,
        label: "Comment",
        value: overlay.value,
        placeholder: "Write a comment. Markdown works.",
        onValueChange: (value) => {
          overlay.value = value
        },
      },
      (root) => Textarea.Field(root, field),
    )
    text(frame, hint.x, hint.y, truncate("Ctrl+S sends  ·  Enter adds a line  ·  Esc closes and keeps the draft", hint.columns), frame.styles.style(MUTED))
  }

  function inset1(rect: Rect): Rect {
    return { x: rect.x + 1, y: rect.y, columns: Math.max(1, rect.columns - 2), rows: rect.rows }
  }

  return {
    viewport,
    draw(frame: Frame, pending: string, onPrompt: (value: string) => void): void {
      const full = frame.rect
      const promptRows = state.prompt ? 1 : 0
      const [header, body, promptRect, status] = split(full, "rows", [1, -1, promptRows, 1])
      if (!header || !body || !status) return
      drawHeader(frame, header)
      const narrow = body.columns < NARROW
      const detailShown = state.detail !== null
      if (narrow) {
        if (state.pane === "sidebar") drawSidebar(frame, body, true)
        else if (state.pane === "detail" && detailShown) drawDetail(frame, body, true)
        else drawList(frame, body, true)
      } else {
        const sidebarWidth = Math.min(34, Math.max(24, Math.floor(body.columns * 0.2)))
        const sizes = detailShown ? [sidebarWidth, 1, -3, 1, -2] : [sidebarWidth, 1, -1]
        const [sidebar, divider, list, divider2, detail] = split(body, "columns", sizes)
        if (sidebar) drawSidebar(frame, sidebar, state.pane === "sidebar")
        if (divider) drawDivider(frame, divider.x, divider)
        if (list) drawList(frame, list, state.pane === "list")
        if (divider2 && detail) {
          drawDivider(frame, divider2.x, divider2)
          drawDetail(frame, detail, state.pane === "detail")
        }
      }
      if (promptRect && promptRows) drawPrompt(frame, promptRect, onPrompt)
      drawStatus(frame, status, pending)
      drawOverlay(frame)
    },
  }
}

export type View = ReturnType<typeof createView>
