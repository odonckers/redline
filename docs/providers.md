# Provider research

Redline talks to issue trackers through providers. Redmine is the first. This
page records how Redmine and the main alternatives expose their data, so the
shared model in [design.md](design.md) fits all of them and no provider has to
fake a feature.

Checked in December 2026 against each vendor's public documentation.

## Authentication

| Tracker | Credential | How it's sent |
| --- | --- | --- |
| Redmine | Per-user API key (My account > API access key) | `X-Redmine-API-Key` header. Some gateways also want `X-Redmine-Username` or other headers. |
| Jira Cloud | Email plus API token | HTTP Basic |
| Linear | Personal API key | `Authorization: <key>` |
| GitHub Issues | Personal access token | `Authorization: Bearer <token>` |
| GitLab | Personal access token | `PRIVATE-TOKEN` header |

Every tracker accepts a long-lived token, and none needs a browser sign-in for
personal use. Redline reads tokens from environment variables only, never from
the config file.

## Rate limits

| Tracker | Published limit | Signals |
| --- | --- | --- |
| Redmine | None built in. Reverse proxies and hosts such as Planio add their own. | `429` or `503`, sometimes `Retry-After` |
| Jira Cloud | Burst limits per endpoint (about 100 GET/s), 20 writes per 2 s per issue, and hourly point quotas for apps | `429`, `Retry-After`, `X-RateLimit-Remaining`, `RateLimit-Reason` |
| Linear | 2,500 requests and 3,000,000 complexity points an hour per user; 10,000 points per query | `X-RateLimit-Requests-Remaining`, `X-RateLimit-Complexity-Remaining`, `...-Reset` |
| GitHub | 5,000 requests an hour; 900 REST points a minute; 100 concurrent; search is lower | `x-ratelimit-remaining`, `x-ratelimit-reset`, `retry-after` |
| GitLab.com | Per-endpoint limits, such as 2,000 requests a minute for authenticated API calls | `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After` |

What this means for Redline:

- One pacer per provider, shared by every request to it: a cap on requests in
  flight, a steady start rate, and a pause for all requests when the server
  says `429` or `503`.
- Honour `Retry-After` first, then a reset header, then backoff with jitter.
- Read the remaining-budget headers when they exist and show them, so a person
  sees the budget before they spend it.
- Never sync a whole tracker. Load the page on screen, cache it, and load more
  when the person scrolls to it.

## Listing and paging

| Tracker | List call | Page size | Paging |
| --- | --- | --- | --- |
| Redmine | `GET /issues.json` | 25 by default, 100 at most | `offset` and `limit`; `total_count` in the reply |
| Jira Cloud | `GET /rest/api/3/search/jql` | up to 100 (5,000 with ids only) | `nextPageToken`; no total |
| Linear | GraphQL `issues(filter:)` | 50 by default, 250 at most | cursor (`after`) |
| GitHub | `GET /repos/:o/:r/issues`, `GET /search/issues` | 30 by default, 100 at most | `page`; search reports `total_count`, capped at 1,000 results |
| GitLab | `GET /issues` | 20 by default, 100 at most | `page` or keyset; `X-Total` |

Redline pages with an opaque cursor string, so offset, page and cursor paging
all fit. A total is optional.

## Filtering and search

| Tracker | Server-side filters | Full-text search |
| --- | --- | --- |
| Redmine | `project_id`, `status_id` (`open`, `closed`, `*`, id), `tracker_id`, `assigned_to_id` (`me`), `author_id`, `fixed_version_id`, `priority_id`, `parent_id`, `issue_id`, `cf_N`, dates with `>=`, `<=`, `><`; sort with `sort=field:desc`; saved queries with `query_id` | `GET /search.json?q=` across issues and more, 100 per page |
| Jira Cloud | JQL: any field, any operator | JQL `text ~ "..."` |
| Linear | GraphQL filter objects on every field | `searchIssues(term:)` |
| GitHub | `state`, `assignee`, `labels`, `milestone`, `since`; search qualifiers | `GET /search/issues?q=` |
| GitLab | `state`, `assignee_username`, `labels`, `milestone`, dates | `search=` on lists |

Redline has one query language. Each provider compiles what it can into native
filters and says which clauses it couldn't. Redline applies those to the
loaded pages and marks the result as filtered locally, so a person knows the
list may be incomplete. A `raw:` escape passes native parameters through
untouched, for things only one tracker has.

## The shape of the work

| Redline | Redmine | Jira | Linear | GitHub | GitLab |
| --- | --- | --- | --- | --- | --- |
| Project | Project (nested) | Project | Team | Repository | Project (in groups) |
| Item | Issue | Issue | Issue | Issue | Issue |
| Item kind | Tracker | Issue type | Label or template | Label or issue type | Label or type |
| Theme or epic | Tracker such as Epic, as a parent issue | Epic | Project or parent issue | Parent issue | Epic |
| Milestone | Version | Fix version or sprint | Cycle or project milestone | Milestone | Milestone or iteration |
| Status | Issue status with `is_closed` | Status with a category | Workflow state with a type | `open` or `closed` | `opened` or `closed` |
| Comment | Journal with notes | Comment | Comment | Comment | Note |

Two things follow from this table:

- **Kinds are mapped, not hard-coded.** Redmine trackers are named by each
  admin, so a provider maps names to Redline's kinds (theme, epic, story, task,
  bug) with sensible defaults that the config can override.
- **Statuses have a category.** Jira and Linear already group statuses into
  backlog, to do, in progress, done and canceled. Redmine only says closed or
  not, so Redline guesses the rest from the name and lets the config override
  it.

## Sources

- [Redmine REST API](https://www.redmine.org/projects/redmine/wiki/Rest_API) and [issues](https://www.redmine.org/projects/redmine/wiki/Rest_Issues)
- [Jira Cloud rate limiting](https://developer.atlassian.com/cloud/jira/platform/rate-limiting)
- [Linear rate limiting](https://linear.app/developers/rate-limiting)
- [GitHub REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- [GitLab.com rate limits](https://docs.gitlab.com/user/gitlab_com/rate_limits/)
