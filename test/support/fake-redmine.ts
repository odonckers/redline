/**
 * A Redmine in memory, answering the REST calls Redline makes, through a
 * `fetch` function. Tests read `requests` to see what Redline asked for.
 */

export interface FakeIssue {
  id: number
  subject: string
  status: number
  tracker: number
  assignee: number | null
  project: number
  updated: string
  notes: string[]
}

const STATUSES = [
  { id: 1, name: "New", is_closed: false },
  { id: 2, name: "In Progress", is_closed: false },
  { id: 5, name: "Closed", is_closed: true },
  { id: 6, name: "Rejected", is_closed: true },
]
const TRACKERS = [
  { id: 1, name: "Bug" },
  { id: 2, name: "Feature" },
  { id: 3, name: "Epic" },
]
const PRIORITIES = [
  { id: 1, name: "Low" },
  { id: 2, name: "Normal" },
  { id: 3, name: "High" },
]
const PROJECTS = [
  { id: 1, identifier: "web", name: "Web" },
  { id: 2, identifier: "design", name: "Design", parent: { id: 1 } },
  { id: 3, identifier: "mobile", name: "Mobile" },
]
const ME = 5

export function issues(count: number): FakeIssue[] {
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1
    return {
      id,
      subject: `Issue number ${id}${id === 3 ? " about the login page" : ""}`,
      status: id % 4 === 0 ? 5 : id % 3 === 0 ? 2 : 1,
      tracker: id % 2 === 0 ? 1 : 2,
      assignee: id % 2 === 1 ? ME : null,
      project: id % 5 === 0 ? 3 : 1,
      updated: new Date(Date.UTC(2026, 11, 1) + id * 60_000).toISOString(),
      notes: [],
    }
  })
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

function issueJson(issue: FakeIssue) {
  const status = STATUSES.find((s) => s.id === issue.status)
  const tracker = TRACKERS.find((t) => t.id === issue.tracker)
  const project = PROJECTS.find((p) => p.id === issue.project)
  return {
    id: issue.id,
    subject: issue.subject,
    status,
    tracker,
    priority: { id: 2, name: "Normal" },
    project: { id: project?.id, name: project?.name },
    author: { id: ME, name: "Dana Developer" },
    ...(issue.assignee ? { assigned_to: { id: issue.assignee, name: "Dana Developer" } } : {}),
    created_on: "2026-11-01T00:00:00Z",
    updated_on: issue.updated,
    due_date: null,
  }
}

export interface Fake {
  fetch: typeof fetch
  requests: { method: string; url: URL; body: unknown; headers: Headers }[]
  data: FakeIssue[]
  /** Answers the next `n` requests with 429 and this Retry-After. */
  throttle: (n: number, retryAfter?: string) => void
}

export function fakeRedmine(data: FakeIssue[] = issues(120), token = "secret"): Fake {
  const requests: Fake["requests"] = []
  let throttled = 0
  let retryAfter: string | undefined

  const handle = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = init.method ?? "GET"
    const headers = new Headers(init.headers)
    const body = typeof init.body === "string" ? JSON.parse(init.body) : null
    requests.push({ method, url, body, headers })
    if (throttled > 0) {
      throttled--
      return json({}, 429, retryAfter === undefined ? {} : { "retry-after": retryAfter })
    }
    if (headers.get("x-redmine-api-key") !== token) return json({}, 401)
    const path = url.pathname.replace(/^\//, "")
    const q = url.searchParams
    if (path === "users/current.json") return json({ user: { id: ME, login: "dev", firstname: "Dana", lastname: "Developer" } })
    if (path === "issue_statuses.json") return json({ issue_statuses: STATUSES })
    if (path === "trackers.json") return json({ trackers: TRACKERS })
    if (path === "enumerations/issue_priorities.json") return json({ issue_priorities: PRIORITIES })
    if (path === "queries.json") return json({ queries: [{ id: 7, name: "Open bugs", is_public: true }], total_count: 1 })
    if (path === "projects.json") return json({ projects: PROJECTS, total_count: PROJECTS.length, offset: 0, limit: 100 })
    if (path === "issues.json") {
      let found = data
      const status = q.get("op[status_id]")
      if (status === "o") found = found.filter((i) => !STATUSES.find((s) => s.id === i.status)?.is_closed)
      if (status === "c") found = found.filter((i) => STATUSES.find((s) => s.id === i.status)?.is_closed)
      if (status === "=") found = found.filter((i) => q.getAll("v[status_id][]").includes(String(i.status)))
      if (q.get("op[assigned_to_id]") === "=" && q.getAll("v[assigned_to_id][]").includes("me")) found = found.filter((i) => i.assignee === ME)
      if (q.get("op[assigned_to_id]") === "!*") found = found.filter((i) => i.assignee === null)
      if (q.get("op[tracker_id]") === "=") found = found.filter((i) => q.getAll("v[tracker_id][]").includes(String(i.tracker)))
      if (q.get("project_id")) found = found.filter((i) => String(i.project) === q.get("project_id"))
      const text = q.get("v[any_searchable][]")
      if (text) found = found.filter((i) => i.subject.toLowerCase().includes(text.toLowerCase()))
      found = [...found].sort((a, b) => (a.updated < b.updated ? 1 : -1))
      const offset = Number(q.get("offset") ?? 0)
      const limit = Number(q.get("limit") ?? 25)
      return json({ issues: found.slice(offset, offset + limit).map(issueJson), total_count: found.length, offset, limit })
    }
    const one = /^issues\/(\d+)\.json$/.exec(path)
    if (one) {
      const issue = data.find((i) => i.id === Number(one[1]))
      if (!issue) return json({}, 404)
      if (method === "PUT") {
        const changes = body.issue as Record<string, unknown>
        if (typeof changes.notes === "string") issue.notes.push(changes.notes)
        if (typeof changes.status_id === "number") issue.status = changes.status_id
        if (typeof changes.assigned_to_id === "number") issue.assignee = changes.assigned_to_id
        issue.updated = new Date().toISOString()
        return json(null, 204)
      }
      return json({
        issue: {
          ...issueJson(issue),
          description: `The description of ${issue.id}.`,
          journals: issue.notes.map((notes, index) => ({ id: index + 1, user: { id: ME, name: "Dana Developer" }, notes, created_on: "2026-12-01T00:00:00Z", details: [] })),
          children: [],
          allowed_statuses: STATUSES,
        },
      })
    }
    return json({}, 404)
  }

  return {
    fetch: handle as typeof fetch,
    requests,
    data,
    throttle(n, after) {
      throttled = n
      retryAfter = after
    },
  }
}
