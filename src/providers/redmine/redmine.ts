import type { Cache } from "../../core/cache.ts"
import { list, maybeRecord, maybeText, record, text } from "../../core/read.ts"
import { createTransport, type Params } from "../../core/transport.ts"
import type { ItemDetail, Person, Project, Status } from "../../core/types.ts"
import type { ProviderConfig } from "../../config/config.ts"
import {
  DEFAULT_FRESHNESS,
  type Freshness,
  type ItemRequest,
  type ListRequest,
  type ListResult,
  type Provider,
  type SavedView,
} from "../provider.ts"
import { compile } from "./compile.ts"
import { type Catalog, catalogOf, detailOf, itemOf, type Naming, pageOf, projectOf, statusOf } from "./map.ts"

const PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100

export interface RedmineOptions {
  config: ProviderConfig
  cache: Cache
  onChange?: () => void
  fetch?: typeof fetch
  freshness?: Freshness
}

export function createRedmine(options: RedmineOptions): Provider {
  const { config } = options
  const fresh = options.freshness ?? DEFAULT_FRESHNESS
  const base = config.url.href.replace(/\/+$/, "")
  const naming: Naming = { kinds: config.kinds, statuses: config.statuses }
  const transport = createTransport({
    baseUrl: config.url,
    headers: { ...config.headers, ...(config.token ? { "X-Redmine-API-Key": config.token } : {}) },
    limits: config.limits,
    cache: options.cache,
    authHint: `Check the API key in ${config.tokenEnv}.`,
    ...(options.onChange ? { onChange: options.onChange } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })

  const none: Params = {}

  async function catalogGet(path: string, reload: boolean): Promise<unknown> {
    const got = await transport.get(path, none, { fresh: reload ? 0 : fresh.catalog, parse: (body) => body })
    return got.value
  }

  async function catalog(reload = false): Promise<Catalog> {
    const [statuses, trackers, priorities] = await Promise.all([
      catalogGet("issue_statuses.json", reload),
      catalogGet("trackers.json", reload),
      catalogGet("enumerations/issue_priorities.json", reload),
    ])
    return catalogOf(statuses, trackers, priorities)
  }

  async function projects(reload = false): Promise<Project[]> {
    const all: Project[] = []
    for (let offset = 0; ; offset += MAX_PAGE_SIZE) {
      const params: Params = { limit: MAX_PAGE_SIZE, offset }
      const got = await transport.get(
        "projects.json",
        params,
        { fresh: reload ? 0 : fresh.catalog, parse: (body) => record(body, "projects reply") },
      )
      const page = list(got.value.projects, "projects").map((value) => projectOf(value, config.name, base))
      all.push(...page)
      const total = typeof got.value.total_count === "number" ? got.value.total_count : 0
      if (page.length === 0 || offset + page.length >= total) return all
    }
  }

  async function run(request: ListRequest, reload: boolean): Promise<ListResult> {
    const [known, projectList] = await Promise.all([catalog(), projects()])
    const compiled = compile(request.query, { catalog: known, projects: projectList, naming })
    const offset = Number(request.cursor ?? 0)
    const params: Params = { ...compiled.params, offset, limit: PAGE_SIZE }
    const toResult = (body: unknown, at: number): ListResult => {
      const page = pageOf(body)
      const items = page.items.map((value) => itemOf(value, config.name, base, known, naming))
      const end = offset + items.length
      return {
        page: {
          items,
          next: items.length > 0 && (page.total === null || end < page.total) ? String(end) : null,
          total: page.total,
        },
        residual: compiled.residual,
        textRemote: compiled.textRemote,
        at,
      }
    }
    const onUpdate = request.onUpdate
    const got = await transport.get("issues.json", params, {
      fresh: reload ? 0 : fresh.lists,
      parse: (body) => body,
      ...(onUpdate && !reload ? { onUpdate: (body: unknown) => onUpdate(toResult(body, Date.now())) } : {}),
    })
    return toResult(got.value, got.at)
  }

  function dropIssue(id: string): void {
    transport.drop(["issues.json", `issues/${id}.json`])
  }

  return {
    name: config.name,
    kind: "redmine",
    where: config.url.host,

    async me(): Promise<Person> {
      const got = await transport.get("users/current.json", none, {
        fresh: fresh.catalog,
        // The reply holds the user's API key: cache only who they are.
        keep: (body) => {
          const user = record(record(body, "reply").user, "user")
          return { user: { id: user.id, login: user.login, firstname: user.firstname, lastname: user.lastname } }
        },
        parse: (body) => {
          const user = record(record(body, "reply").user, "user")
          const name = [maybeText(user.firstname), maybeText(user.lastname)].filter(Boolean).join(" ")
          return { id: text(user.id, "user id"), name: name || text(user.login, "login") }
        },
      })
      return got.value
    },

    projects,

    list: (request) => run(request, request.reload ?? false),

    async item(id: string, request: ItemRequest = {}): Promise<ItemDetail> {
      const known = await catalog()
      const onUpdate = request.onUpdate
      const params: Params = { include: "journals,children" }
      const got = await transport.get(`issues/${id}.json`, params, {
        fresh: request.reload ? 0 : fresh.items,
        parse: (body) => detailOf(body, config.name, base, known, naming),
        ...(onUpdate && !request.reload ? { onUpdate } : {}),
      })
      return got.value
    },

    async transitions(id: string): Promise<Status[]> {
      const known = await catalog()
      const params: Params = { include: "allowed_statuses" }
      const got = await transport.get(`issues/${id}.json`, params, {
        fresh: fresh.items,
        parse: (body) => {
          const issue = record(record(body, "reply").issue, "issue")
          const allowed = Array.isArray(issue.allowed_statuses) ? issue.allowed_statuses : []
          return allowed.map((value: unknown) => statusOf(value, known, naming))
        },
      })
      return got.value
    },

    async savedViews(): Promise<SavedView[]> {
      const params: Params = { limit: MAX_PAGE_SIZE }
      const got = await transport.get("queries.json", params, {
        fresh: fresh.catalog,
        parse: (body) =>
          list(record(body, "reply").queries, "queries").map((value) => {
            const raw = record(value, "query")
            const id = text(raw.id, "query id")
            const project = maybeRecord(raw.project)
            const scope = typeof raw.project_id === "number" ? ` raw:project_id=${raw.project_id}` : project ? ` raw:project_id=${String(project.id)}` : ""
            return { id, name: text(raw.name, "query name"), query: `raw:query_id=${id}${scope}` }
          }),
      })
      return got.value
    },

    async comment(id: string, body: string): Promise<void> {
      await transport.send("PUT", `issues/${id}.json`, { issue: { notes: body } })
      dropIssue(id)
    },

    async setStatus(id: string, statusId: string): Promise<void> {
      await transport.send("PUT", `issues/${id}.json`, { issue: { status_id: Number(statusId) } })
      dropIssue(id)
    },

    async assign(id: string, personId: string | null): Promise<void> {
      await transport.send("PUT", `issues/${id}.json`, { issue: { assigned_to_id: personId === null ? "" : Number(personId) } })
      dropIssue(id)
    },

    webUrl: (id) => `${base}/issues/${id}`,

    clearCache: () => transport.drop([""]),

    status: () => transport.status(),
  }
}
