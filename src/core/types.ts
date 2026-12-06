/** The name a provider has in the config, such as `work`. */
export type ProviderName = string & { readonly __brand: "ProviderName" }

export const KINDS = ["theme", "epic", "story", "task", "bug"] as const
export type Kind = (typeof KINDS)[number]

/** What a status means, whatever a tracker calls it. */
export const STATUS_CATEGORIES = ["backlog", "todo", "active", "done", "canceled"] as const
export type StatusCategory = (typeof STATUS_CATEGORIES)[number]

export function isClosed(category: StatusCategory): boolean {
  return category === "done" || category === "canceled"
}

export interface Person {
  id: string
  name: string
}

export interface Status {
  id: string
  name: string
  category: StatusCategory
}

export interface Project {
  provider: ProviderName
  id: string
  /** The short name people type, such as a Redmine identifier. */
  key: string
  name: string
  parentId: string | null
  url: string
}

export interface Milestone {
  id: string
  name: string
}

export interface Item {
  provider: ProviderName
  id: string
  /** How the tracker shows it: `#123`, `WEB-42`. */
  ref: string
  title: string
  kind: Kind
  /** The tracker's own name for the kind: a Redmine tracker. */
  kindName: string
  status: Status
  priority: { name: string; rank: number } | null
  assignee: Person | null
  author: Person | null
  project: { id: string; name: string }
  milestone: Milestone | null
  parentId: string | null
  created: string
  updated: string
  due: string | null
  url: string
}

export interface Comment {
  id: string
  author: Person | null
  at: string
  body: string
  /** Field changes made with the comment, in words: "Status: New → Done". */
  changes: string[]
}

export interface ItemDetail extends Item {
  description: string
  comments: Comment[]
  children: { id: string; ref: string; title: string }[]
}

/** One page of a list, and where the next one starts. */
export interface Page<T> {
  items: T[]
  /** Pass to load the next page; null on the last page. */
  next: string | null
  /** How many there are in all, when the tracker says. */
  total: number | null
}
