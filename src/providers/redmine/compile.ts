import type { Filter, Op, Query } from "../../core/query.ts"
import type { Params } from "../../core/transport.ts"
import { isClosed, type Project } from "../../core/types.ts"
import { type Catalog, categoryOf, kindOf, type Naming } from "./map.ts"

export interface Compiled {
  params: Params
  residual: Filter[]
  textRemote: boolean
}

export interface CompileContext {
  catalog: Catalog
  projects: readonly Project[]
  naming: Naming
}

const SORTS = {
  updated: "updated_on",
  created: "created_on",
  priority: "priority",
  due: "due_date",
  id: "id",
} as const

const DATE_FIELDS = { updated: "updated_on", created: "created_on", due: "due_date" } as const

const DAY = 86_400_000

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10)
}

/** `>` and `<` as Redmine's `>=` and `<=`, which are all it has. */
function dateTerm(op: Op, day: string): [string, string] {
  switch (op) {
    case "=":
      return ["=", day]
    case ">=":
      return [">=", day]
    case "<=":
      return ["<=", day]
    case ">":
      return [">=", shiftDay(day, 1)]
    case "<":
      return ["<=", shiftDay(day, -1)]
  }
}

export function findProject(projects: readonly Project[], value: string): Project | null {
  const lower = value.toLowerCase()
  return (
    projects.find((project) => project.key.toLowerCase() === lower || project.id === value) ??
    projects.find((project) => project.name.toLowerCase() === lower) ??
    null
  )
}

const numeric = (value: string): boolean => /^#?\d+$/.test(value)
const bare = (value: string): string => value.replace(/^#/, "")

/**
 * A query as Redmine's issue filter parameters (`f[]`, `op[...]`, `v[...][]`),
 * which `/issues.json` reads as its own issue list does. What Redmine can't
 * filter on comes back as `residual`.
 */
export function compile(query: Query, context: CompileContext): Compiled {
  const { catalog, projects, naming } = context
  const raw = Object.fromEntries(query.raw)
  const savedQuery = "query_id" in raw
  const residual: Filter[] = []
  const fields: string[] = []
  const params: Record<string, string | string[]> = {}

  function add(field: string, op: string, values: string[] = []): boolean {
    if (savedQuery || fields.includes(field)) return false
    fields.push(field)
    params[`op[${field}]`] = op
    if (values.length > 0) params[`v[${field}][]`] = values
    return true
  }

  function place(filter: Filter, field: string, op: string, values: string[] = []): void {
    if (!add(field, op, values)) residual.push(filter)
  }

  for (const filter of query.filters) {
    const { value, negate } = filter
    const lower = value.toLowerCase()
    const is = negate ? "!" : "="
    switch (filter.field) {
      case "status": {
        if (lower === "open" || lower === "closed") {
          // By category, not Redmine's is_closed, so the config's statuses table counts.
          const wantOpen = (lower === "open") !== negate
          const ids = catalog.statuses
            .filter((status) => isClosed(categoryOf(status.name, status.closed, naming)) !== wantOpen)
            .map((status) => status.id)
          if (ids.length > 0) place(filter, "status_id", "=", ids)
          else residual.push(filter)
        } else if (lower === "any") {
          if (negate) residual.push(filter)
          else place(filter, "status_id", "*")
        } else {
          const ids = catalog.statuses
            .filter((status) => status.name.toLowerCase() === lower || status.id === value || categoryOf(status.name, status.closed, naming) === lower)
            .map((status) => status.id)
          if (ids.length > 0) place(filter, "status_id", is, ids)
          else residual.push(filter)
        }
        break
      }
      case "assignee":
      case "author": {
        const field = filter.field === "assignee" ? "assigned_to_id" : "author_id"
        if (lower === "me" || numeric(value)) place(filter, field, is, [bare(lower)])
        else if (lower === "none" && filter.field === "assignee") place(filter, field, negate ? "*" : "!*")
        else residual.push(filter)
        break
      }
      case "project": {
        const project = findProject(projects, value)
        if (!project) residual.push(filter)
        else if (!negate && params.project_id === undefined && !savedQuery) params.project_id = project.id
        else place(filter, "project_id", is, [project.id])
        break
      }
      case "kind": {
        const ids = catalog.trackers.filter((tracker) => kindOf(tracker.name, naming) === lower).map((tracker) => tracker.id)
        if (ids.length > 0) place(filter, "tracker_id", is, ids)
        else residual.push(filter)
        break
      }
      case "milestone": {
        if (lower === "none") place(filter, "fixed_version_id", negate ? "*" : "!*")
        else if (numeric(value)) place(filter, "fixed_version_id", is, [bare(value)])
        else residual.push(filter)
        break
      }
      case "priority": {
        const ids = catalog.priorities.filter((priority) => priority.name.toLowerCase() === lower).map((priority) => priority.id)
        if (ids.length > 0) place(filter, "priority_id", is, ids)
        else residual.push(filter)
        break
      }
      case "parent":
      case "id": {
        const field = filter.field === "parent" ? "parent_id" : "issue_id"
        // Redmine's parent filter has no "is not", and ignores one it's sent.
        if (numeric(value) && !(negate && field === "parent_id")) place(filter, field, is, [bare(value)])
        else residual.push(filter)
        break
      }
      case "updated":
      case "created":
      case "due": {
        if (negate) residual.push(filter)
        else {
          const [op, day] = dateTerm(filter.op, value)
          place(filter, DATE_FIELDS[filter.field], op, [day])
        }
        break
      }
    }
  }

  let textRemote = false
  if (query.text) textRemote = add("any_searchable", "~", [query.text])
  if (!savedQuery) {
    if (!fields.includes("status_id")) add("status_id", "*")
    params["f[]"] = fields
    params.set_filter = "1"
  }
  if (query.sort) {
    params.sort = `${SORTS[query.sort.field]}${query.sort.desc ? ":desc" : ""}`
  } else if (!savedQuery) {
    params.sort = "updated_on:desc"
  }
  for (const [name, value] of query.raw) params[name] = value
  return { params, residual, textRemote }
}
