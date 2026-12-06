import { isClosed, type Item, KINDS, STATUS_CATEGORIES } from "./types.ts"

export const FIELDS = [
  "status",
  "assignee",
  "author",
  "project",
  "kind",
  "milestone",
  "priority",
  "parent",
  "id",
  "updated",
  "created",
  "due",
] as const
export type Field = (typeof FIELDS)[number]

const DATE_FIELDS: ReadonlySet<Field> = new Set(["updated", "created", "due"])
export const SORT_FIELDS = ["updated", "created", "priority", "due", "id"] as const
export type SortField = (typeof SORT_FIELDS)[number]

export type Op = "=" | ">" | "<" | ">=" | "<="

export interface Filter {
  field: Field
  op: Op
  /** Dates are already resolved to `YYYY-MM-DD`. */
  value: string
  negate: boolean
}

export interface Query {
  filters: Filter[]
  /** Free text, words joined by single spaces. */
  text: string
  sort: { field: SortField; desc: boolean } | null
  /** `raw:name=value` terms, passed to the tracker untouched. */
  raw: [string, string][]
}

export type Parsed = { ok: true; query: Query } | { ok: false; error: string }

/** Splits on spaces outside double quotes; quotes group and are dropped. */
function tokens(source: string): string[] | null {
  const out: string[] = []
  let current = ""
  let quoted = false
  let started = false
  for (const ch of source) {
    if (ch === '"') {
      quoted = !quoted
      started = true
    } else if (!quoted && /\s/.test(ch)) {
      if (started) out.push(current)
      current = ""
      started = false
    } else {
      current += ch
      started = true
    }
  }
  if (quoted) return null
  if (started) out.push(current)
  return out
}

function isField(name: string): name is Field {
  return (FIELDS as readonly string[]).includes(name)
}

function isSortField(name: string): name is SortField {
  return (SORT_FIELDS as readonly string[]).includes(name)
}

const DAY = 86_400_000

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10)
}

/** `2026-11-01`, `today`, `yesterday`, `-7d`, `-2w`, `-3m`, `+1d`: a day, or null. */
export function resolveDate(value: string, now: Date): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))) return value
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (value === "today") return isoDay(today)
  if (value === "yesterday") return isoDay(today - DAY)
  const relative = /^([+-])(\d+)([dwm])$/.exec(value)
  if (!relative) return null
  const [, sign, amount, unit] = relative
  const days = Number(amount) * (unit === "d" ? 1 : unit === "w" ? 7 : 30)
  return isoDay(today + (sign === "-" ? -days : days) * DAY)
}

const OPS: readonly Op[] = [">=", "<=", ">", "<"]

export function parseQuery(source: string, now = new Date()): Parsed {
  const words = tokens(source)
  if (!words) return { ok: false, error: "A quote is never closed." }
  const query: Query = { filters: [], text: "", sort: null, raw: [] }
  const text: string[] = []
  for (const word of words) {
    const colon = word.indexOf(":")
    const negate = word.startsWith("-") && colon > 1
    const name = word.slice(negate ? 1 : 0, colon).toLowerCase()
    let value = word.slice(colon + 1)
    if (colon <= 0 || !(isField(name) || name === "sort" || name === "raw")) {
      text.push(word)
      continue
    }
    if (name === "sort") {
      const desc = value.startsWith("-")
      const field = desc ? value.slice(1) : value
      if (!isSortField(field)) {
        return { ok: false, error: `Can't sort by "${field}". Try ${SORT_FIELDS.join(", ")}.` }
      }
      query.sort = { field, desc }
      continue
    }
    if (name === "raw") {
      const eq = value.indexOf("=")
      if (eq <= 0) return { ok: false, error: `Write raw terms as raw:name=value.` }
      query.raw.push([value.slice(0, eq), value.slice(eq + 1)])
      continue
    }
    if (!isField(name)) continue
    let op: Op = "="
    if (DATE_FIELDS.has(name)) {
      const found = OPS.find((candidate) => value.startsWith(candidate))
      if (found) {
        op = found
        value = value.slice(found.length)
      }
      const day = resolveDate(value, now)
      if (!day) {
        return { ok: false, error: `"${value}" isn't a date. Try 2026-11-01, today or -7d.` }
      }
      value = day
    }
    if (value === "") return { ok: false, error: `${name}: needs a value.` }
    if (name === "kind" && !(KINDS as readonly string[]).includes(value.toLowerCase())) {
      return { ok: false, error: `"${value}" isn't a kind. Try ${KINDS.join(", ")}.` }
    }
    query.filters.push({ field: name, op, value, negate })
  }
  query.text = text.join(" ")
  return { ok: true, query }
}

function quote(value: string): string {
  return /[\s"]/.test(value) || value === "" ? `"${value.replaceAll('"', "")}"` : value
}

/** The query as text that parses back to the same query. */
export function printQuery(query: Query): string {
  const parts: string[] = []
  for (const filter of query.filters) {
    const op = filter.op === "=" ? "" : filter.op
    parts.push(`${filter.negate ? "-" : ""}${filter.field}:${op}${quote(filter.value)}`)
  }
  if (query.sort) parts.push(`sort:${query.sort.desc ? "-" : ""}${query.sort.field}`)
  for (const [name, value] of query.raw) parts.push(`raw:${name}=${quote(value)}`)
  if (query.text) parts.push(query.text)
  return parts.join(" ")
}

/** Who "me" is, and project ids under a project, for matching on the client. */
export interface MatchContext {
  me: string | null
  /** The ids of a project and all its sub-projects, by key, id or name. */
  projectTree: (project: string) => ReadonlySet<string> | null
}

function same(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0
}

function compare(actual: string | null, filter: Filter): boolean {
  if (actual === null) return false
  const day = actual.slice(0, 10)
  switch (filter.op) {
    case "=":
      return day === filter.value
    case ">":
      return day > filter.value
    case "<":
      return day < filter.value
    case ">=":
      return day >= filter.value
    case "<=":
      return day <= filter.value
  }
}

function person(value: string, who: Item["assignee"], context: MatchContext): boolean {
  if (value === "me") return who !== null && who.id === context.me
  if (value === "none") return who === null
  return who !== null && (who.id === value || who.name.toLowerCase().includes(value.toLowerCase()))
}

function status(value: string, item: Item): boolean {
  const lower = value.toLowerCase()
  if (lower === "any") return true
  if (lower === "open") return !isClosed(item.status.category)
  if (lower === "closed") return isClosed(item.status.category)
  if ((STATUS_CATEGORIES as readonly string[]).includes(lower)) return item.status.category === lower
  return same(item.status.name, value) || item.status.id === value
}

function matches(filter: Filter, item: Item, context: MatchContext): boolean {
  const { value } = filter
  switch (filter.field) {
    case "status":
      return status(value, item)
    case "assignee":
      return person(value, item.assignee, context)
    case "author":
      return person(value, item.author, context)
    case "project": {
      const tree = context.projectTree(value)
      return tree ? tree.has(item.project.id) : same(item.project.name, value)
    }
    case "kind":
      return item.kind === value.toLowerCase()
    case "milestone":
      if (value === "none") return item.milestone === null
      return item.milestone !== null && (same(item.milestone.name, value) || item.milestone.id === value)
    case "priority":
      return item.priority !== null && same(item.priority.name, value)
    case "parent":
      return item.parentId === value.replace(/^#/, "")
    case "id":
      return item.id === value.replace(/^#/, "")
    case "updated":
      return compare(item.updated, filter)
    case "created":
      return compare(item.created, filter)
    case "due":
      return compare(item.due, filter)
  }
}

/** Whether an item passes every filter: for filters a tracker couldn't run. */
export function matchItem(filters: readonly Filter[], item: Item, context: MatchContext): boolean {
  return filters.every((filter) => matches(filter, item, context) !== filter.negate)
}

/** Whether free text appears in an item's title or ref, every word of it. */
export function matchText(text: string, item: Item): boolean {
  const haystack = `${item.ref} ${item.title}`.toLowerCase()
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}
