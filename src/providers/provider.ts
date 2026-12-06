import type { Filter, Query } from "../core/query.ts"
import type { TransportStatus } from "../core/transport.ts"
import type { Item, ItemDetail, Page, Person, Project, ProviderName, Status } from "../core/types.ts"

/** How long answers stay fresh enough to show without asking again, in ms. */
export interface Freshness {
  /** Lists of items. */
  lists: number
  /** One item with its comments. */
  items: number
  /** Projects, statuses, trackers and who you are: they rarely change. */
  catalog: number
}

export const DEFAULT_FRESHNESS: Freshness = {
  lists: 2 * 60_000,
  items: 5 * 60_000,
  catalog: 24 * 60 * 60_000,
}

export interface ListRequest {
  query: Query
  /** Where to start: null for the first page, else a page's `next`. */
  cursor: string | null
  /** Ask the tracker even when a cached answer is fresh. */
  reload?: boolean
  /** A newer answer for a stale page shown from the cache. */
  onUpdate?: (result: ListResult) => void
}

export interface ListResult {
  page: Page<Item>
  /** Filters the tracker couldn't run, for Redline to apply to the page. */
  residual: Filter[]
  /** Whether the free text was searched by the tracker. False: Redline matches titles. */
  textRemote: boolean
  /** When the page was fetched. */
  at: number
}

export interface SavedView {
  id: string
  name: string
  /** The query that runs it, such as `raw:query_id=4`. */
  query: string
}

export interface ItemRequest {
  reload?: boolean
  onUpdate?: (item: ItemDetail) => void
}

/**
 * One tracker. Providers turn Redline's queries into requests and replies
 * into Redline's model. Pacing, retries and caching are the transport's.
 */
export interface Provider {
  name: ProviderName
  /** `redmine` */
  kind: string
  /** Where it is, for people: a host name. */
  where: string
  me(): Promise<Person>
  projects(reload?: boolean): Promise<Project[]>
  list(request: ListRequest): Promise<ListResult>
  item(id: string, request?: ItemRequest): Promise<ItemDetail>
  /** The statuses an item may move to from where it is. */
  transitions(id: string): Promise<Status[]>
  /** The tracker's own saved queries, shown as views. */
  savedViews(): Promise<SavedView[]>
  comment(id: string, body: string): Promise<void>
  setStatus(id: string, statusId: string): Promise<void>
  assign(id: string, personId: string | null): Promise<void>
  /** The item's page on the tracker's website. */
  webUrl(id: string): string
  /** Forgets everything cached for this provider. */
  clearCache(): void
  status(): TransportStatus
}
