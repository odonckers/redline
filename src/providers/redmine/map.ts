import { TrackerError } from "../../core/errors.ts"
import { list, maybeNumber, maybeRecord, maybeText, record, text } from "../../core/read.ts"
import type {
  Comment,
  Item,
  ItemDetail,
  Kind,
  Person,
  Project,
  ProviderName,
  Status,
  StatusCategory,
} from "../../core/types.ts"

/** What a Redmine server calls things, read once and cached for a day. */
export interface Catalog {
  statuses: { id: string; name: string; closed: boolean }[]
  trackers: { id: string; name: string }[]
  priorities: { id: string; name: string }[]
}

export interface Naming {
  kinds: Record<string, Kind>
  statuses: Record<string, StatusCategory>
}

/** A tracker's kind: the config's word for it, else a guess from its name. */
export function kindOf(tracker: string, naming: Naming): Kind {
  const name = tracker.toLowerCase()
  const configured = naming.kinds[name]
  if (configured) return configured
  if (/bug|defect|incident|error/.test(name)) return "bug"
  if (/theme|initiative/.test(name)) return "theme"
  if (/epic/.test(name)) return "epic"
  if (/story|feature|requirement/.test(name)) return "story"
  return "task"
}

/** A status's category: the config's word for it, else a guess from its name. */
export function categoryOf(name: string, closed: boolean, naming: Naming): StatusCategory {
  const lower = name.toLowerCase()
  const configured = naming.statuses[lower]
  if (configured) return configured
  if (closed) return /reject|cancel|won.?t|duplicate|invalid|declin/.test(lower) ? "canceled" : "done"
  if (/backlog|icebox|someday|later/.test(lower)) return "backlog"
  if (/new|open|to ?do|ready|planned/.test(lower)) return "todo"
  return "active"
}

/** Issue ids go into URLs and commands, so only digits are accepted. */
function issueId(value: unknown): string {
  const id = text(value, "issue id")
  if (!/^\d+$/.test(id)) throw new TrackerError("bad-reply", `The tracker sent an issue id that isn't a number: ${JSON.stringify(id).slice(0, 20)}`)
  return id
}

function person(value: unknown): Person | null {
  const found = maybeRecord(value)
  if (!found) return null
  return { id: text(found.id, "person id"), name: maybeText(found.name) ?? `#${String(found.id)}` }
}

export function statusOf(value: unknown, catalog: Catalog | null, naming: Naming): Status {
  const raw = record(value, "status")
  const id = text(raw.id, "status id")
  const name = text(raw.name, "status name")
  const known = catalog?.statuses.find((status) => status.id === id)
  const closed = typeof raw.is_closed === "boolean" ? raw.is_closed : (known?.closed ?? false)
  return { id, name, category: categoryOf(name, closed, naming) }
}

export function itemOf(
  value: unknown,
  provider: ProviderName,
  base: string,
  catalog: Catalog | null,
  naming: Naming,
): Item {
  const raw = record(value, "issue")
  const id = issueId(raw.id)
  const tracker = record(raw.tracker, "tracker")
  const project = record(raw.project, "project")
  const priority = maybeRecord(raw.priority)
  const priorityId = priority ? text(priority.id, "priority id") : null
  const rank = catalog?.priorities.findIndex((candidate) => candidate.id === priorityId) ?? -1
  const version = maybeRecord(raw.fixed_version)
  const parent = maybeRecord(raw.parent)
  const kindName = text(tracker.name, "tracker name")
  return {
    provider,
    id,
    ref: `#${id}`,
    title: text(raw.subject, "subject"),
    kind: kindOf(kindName, naming),
    kindName,
    status: statusOf(raw.status, catalog, naming),
    priority: priority ? { name: text(priority.name, "priority name"), rank: rank >= 0 ? rank : Number(priorityId) } : null,
    assignee: person(raw.assigned_to),
    author: person(raw.author),
    project: { id: text(project.id, "project id"), name: text(project.name, "project name") },
    milestone: version ? { id: text(version.id, "version id"), name: text(version.name, "version name") } : null,
    parentId: parent ? text(parent.id, "parent id") : null,
    created: text(raw.created_on, "created_on"),
    updated: text(raw.updated_on, "updated_on"),
    due: maybeText(raw.due_date),
    url: `${base}/issues/${id}`,
  }
}

const FIELD_NAMES: Record<string, string> = {
  status_id: "Status",
  assigned_to_id: "Assignee",
  priority_id: "Priority",
  tracker_id: "Kind",
  fixed_version_id: "Milestone",
  subject: "Title",
  due_date: "Due",
  start_date: "Start",
  done_ratio: "% done",
  parent_id: "Parent",
  project_id: "Project",
  category_id: "Category",
  estimated_hours: "Estimate",
  description: "Description",
  child_id: "Sub-item",
}

function changeOf(detail: unknown, catalog: Catalog | null): string | null {
  const raw = maybeRecord(detail)
  if (!raw) return null
  const name = maybeText(raw.name) ?? ""
  const property = maybeText(raw.property)
  if (property === "attachment") return `Attached ${maybeText(raw.new_value) ?? "a file"}`
  if (property === "relation") return `Related to #${maybeText(raw.new_value) ?? maybeText(raw.old_value) ?? "?"}`
  if (property === "cf") return `Custom field ${name} changed`
  const label = FIELD_NAMES[name] ?? name
  if (name === "description") return "Changed the description"
  const nameOf = (value: string | null): string => {
    if (value === null || value === "") return "none"
    if (name === "status_id") return catalog?.statuses.find((status) => status.id === value)?.name ?? value
    if (name === "priority_id") return catalog?.priorities.find((priority) => priority.id === value)?.name ?? value
    if (name === "tracker_id") return catalog?.trackers.find((tracker) => tracker.id === value)?.name ?? value
    if (name.endsWith("_id")) return `#${value}`
    return value
  }
  return `${label}: ${nameOf(maybeText(raw.old_value))} → ${nameOf(maybeText(raw.new_value))}`
}

export function detailOf(
  value: unknown,
  provider: ProviderName,
  base: string,
  catalog: Catalog | null,
  naming: Naming,
): ItemDetail {
  const raw = record(record(value, "reply").issue, "issue")
  const item = itemOf(raw, provider, base, catalog, naming)
  const comments: Comment[] = (Array.isArray(raw.journals) ? raw.journals : []).map((journal: unknown) => {
    const entry = record(journal, "journal")
    return {
      id: text(entry.id, "journal id"),
      author: person(entry.user),
      at: text(entry.created_on, "journal date"),
      body: maybeText(entry.notes) ?? "",
      changes: (Array.isArray(entry.details) ? entry.details : [])
        .map((detail: unknown) => changeOf(detail, catalog))
        .filter((change): change is string => change !== null),
    }
  })
  const children = (Array.isArray(raw.children) ? raw.children : []).map((child: unknown) => {
    const entry = record(child, "child issue")
    const id = issueId(entry.id)
    return { id, ref: `#${id}`, title: maybeText(entry.subject) ?? "" }
  })
  return {
    ...item,
    description: maybeText(raw.description) ?? "",
    comments: comments.filter((comment) => comment.body !== "" || comment.changes.length > 0),
    children,
  }
}

export function projectOf(value: unknown, provider: ProviderName, base: string): Project {
  const raw = record(value, "project")
  const key = text(raw.identifier, "project identifier")
  const parent = maybeRecord(raw.parent)
  return {
    provider,
    id: text(raw.id, "project id"),
    key,
    name: text(raw.name, "project name"),
    parentId: parent ? text(parent.id, "parent project id") : null,
    url: `${base}/projects/${key}`,
  }
}

export function catalogOf(statuses: unknown, trackers: unknown, priorities: unknown): Catalog {
  return {
    statuses: list(record(statuses, "statuses").issue_statuses, "issue_statuses").map((value) => {
      const raw = record(value, "status")
      return { id: text(raw.id, "status id"), name: text(raw.name, "status name"), closed: raw.is_closed === true }
    }),
    trackers: list(record(trackers, "trackers").trackers, "trackers").map((value) => {
      const raw = record(value, "tracker")
      return { id: text(raw.id, "tracker id"), name: text(raw.name, "tracker name") }
    }),
    priorities: list(record(priorities, "priorities").issue_priorities, "issue_priorities").map((value) => {
      const raw = record(value, "priority")
      return { id: text(raw.id, "priority id"), name: text(raw.name, "priority name") }
    }),
  }
}

export function pageOf(value: unknown): { items: unknown[]; total: number | null; offset: number } {
  const raw = record(value, "reply")
  return {
    items: list(raw.issues, "issues"),
    total: maybeNumber(raw.total_count),
    offset: maybeNumber(raw.offset) ?? 0,
  }
}

