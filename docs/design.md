# Design

Redline is a terminal client for issue trackers. You keep it open in a
terminal, move with Vim keys or the arrows, and read and update your work
without a browser. Redmine is the first tracker it supports. The model below
is shaped so Jira, Linear, GitHub and GitLab fit it too; see
[providers.md](providers.md) for the research behind it.

## Goals

- **Quiet on the network.** Ask a tracker only for what is on screen. Cache
  what came back. Pace every request so nobody gets rate limited.
- **Several trackers at once.** A work Redmine and a personal one side by
  side, with one list of everything assigned to you.
- **One query language.** The same query works on every tracker. Each
  provider runs as much of it on the server as it can.
- **Keys first.** Vim keys and arrow keys both work everywhere. You only
  type in text fields, so the only modes are `NORMAL` and, while a text field
  has the keys, `INSERT`. The status line always shows which.
- **Config in files, secrets in the environment.** Config follows the XDG
  base directory spec. Tokens only ever come from environment variables.

## The model

```
Provider ──< Project ──< Item >── Milestone
                          │
                          ├── Status (with a category)
                          ├── Kind (theme, epic, story, task, bug)
                          └── Comments
```

- **Provider**: one configured tracker, such as `work` or `home`.
- **Project**: a Redmine project, Jira project, Linear team or repository.
  Projects can nest.
- **Item**: an issue, story or task. Items can have a parent, which is how
  themes and epics hold their stories.
- **Kind**: what an item is. Redmine trackers map to kinds by name, and the
  config can change the mapping.
- **Status category**: `backlog`, `todo`, `active`, `done` or `canceled`.
  Lists, colours and the `status:open` filter use the category, not the name.
- **Milestone**: a Redmine version, Jira fix version, Linear cycle or GitHub
  milestone.

## Config

Redline reads `$XDG_CONFIG_HOME/redline/config.toml`, which is
`~/.config/redline/config.toml` when `XDG_CONFIG_HOME` is unset, on macOS too.
`REDLINE_CONFIG` points it at another file.

```toml
# The provider Redline opens on. The first one when unset.
default = "work"

[providers.work]
kind = "redmine"
url = "https://redmine.example.com"
token_env = "REDLINE_WORK_TOKEN"     # the variable that holds the API key

[providers.work.headers]              # extra headers a gateway wants
X-Redmine-Username = "${REDLINE_WORK_USER}"

[providers.work.limits]
per_minute = 60                       # requests started a minute, on average
at_once = 2                           # requests in flight

[providers.work.kinds]                # tracker name = Redline kind
Epic = "epic"
"User story" = "story"

[providers.work.statuses]             # status name = category
Resolved = "done"

[providers.home]
kind = "redmine"
url = "${HOME_REDMINE_URL}"
token_env = "HOME_REDMINE_KEY"

[[views]]
name = "Bugs this week"
query = "kind:bug updated:>-7d status:open"

[[views]]
name = "Release 2.0"
provider = "work"
query = "milestone:\"2.0\" sort:priority"
```

- Any string can use `${VAR}`, which is replaced with that environment
  variable. A missing variable is an error that names it.
- `token_env` defaults to `REDLINE_<NAME>_TOKEN`: the provider's name in
  upper case, with anything but letters and digits turned into `_`. So
  `my-work` reads `REDLINE_MY_WORK_TOKEN`.
- A provider whose token isn't set still shows in the sidebar, with the line
  to add to your shell profile. The others work as usual.
- A view without `provider` runs on every provider and merges the results.
- `limits` default to 60 requests a minute and 2 at once. Up to 8 may start
  back to back, so opening Redline is quick; past that they're spaced out.
- `kinds` and `statuses` change Redline's guesses. Without them, a tracker
  named like "Bug" or "Defect" is a bug, "Epic" an epic, "Story" or
  "Feature" a story, and anything else a task. A closed status named like
  "Rejected" is canceled, other closed ones are done, "Backlog" is backlog,
  "New" or "Open" is to do, and other open ones are active.
- With no config file, `REDLINE_URL` and `REDLINE_TOKEN` define one Redmine
  provider called `redmine`.
- The cache lives in `$XDG_CACHE_HOME/redline` (`~/.cache/redline`). Deleting
  it is always safe: `redline cache clear` does.
- `redline config init` writes a starting config, `redline config check`
  signs in to each provider and reports, and `redline config path` prints
  where the file is.

## Queries

A query is a list of terms. Terms with a field filter; other words search the
text.

| Term | Means |
| --- | --- |
| `status:open` | Not done or canceled. Also `closed`, `any`, a category (`active`), or a status name |
| `assignee:me` | Assigned to you. Also `none`, or a name |
| `author:me` | Created by you |
| `project:web` | In a project, by identifier or name, with its sub-projects |
| `kind:bug` | `theme`, `epic`, `story`, `task` or `bug` |
| `milestone:"2.0"` | In a milestone, by name. `none` for no milestone |
| `priority:high` | By priority name |
| `parent:123` | Children of an item |
| `updated:>-7d` | Dates: `>`, `<`, `>=`, `<=` before a date (`2026-11-01`), a relative date (`-7d`, `-2w`), `today` or `yesterday`. Also `created:` and `due:` |
| `sort:-updated` | Sort by `updated`, `created`, `priority`, `due` or `id`. A leading `-` sorts newest or highest first |
| `-kind:bug` | A leading `-` negates any filter |
| `raw:status_id=3` | Passed to the tracker untouched |
| `login page` | Free text: searches titles and descriptions |

A provider runs every term it can on the server. Terms it can't run are
applied to the pages it loaded, and the list says so with a `≈` mark, since
items on pages not loaded yet could match.

`redline query 'assignee:me status:open' --json` runs a query from a shell.

## Keys

Keys work the same in every pane. `?` shows them all.

| Key | Does |
| --- | --- |
| `j` `k` / `↓` `↑` | Move down and up. A count repeats: `5j` |
| `h` `l` / `←` `→` | Move between the sidebar, the list and the item |
| `Tab` `Shift+Tab` | Same as `l` and `h` |
| `gg` `G` / `Home` `End` | First and last |
| `Ctrl+d` `Ctrl+u` / `PgDn` `PgUp` | Half a page down and up |
| `Enter` | Open the item or view under the cursor |
| `Esc` | Close what's open, or go back a pane |
| `/` | Filter the loaded list as you type. No requests |
| `s` | Query the tracker (the query bar) |
| `:` | Command line |
| `r` | Reload what's on screen from the tracker |
| `c` | Comment on the item |
| `t` | Change the item's status |
| `a` | Assign the item to you |
| `o` | Open in the browser |
| `y` | Copy the item's link |
| `?` | Help |
| `q` | Quit |

Commands: `:q`, `:view <name>`, `:provider <name>`, `:open <id>`, `:reload`,
`:cache clear`, `:help`.

Typing happens in the filter, the query bar, the command line and the comment
box. Each shows `INSERT` while it has the keys, and `Esc` leaves it.

## Requests

Every request goes through its provider's transport:

1. **Cache.** Answers are kept on disk by request. A fresh answer is used
   without asking the tracker. A stale one is shown at once and refreshed in
   the background. Lists stay fresh for 2 minutes, items for 5, and projects,
   statuses and trackers for a day. `r` asks again now.
2. **Pacer.** At most `at_once` requests in flight, and `per_minute` started a
   minute on average: a burst of 8, then evenly spaced. What you are waiting
   for goes before background refreshes.
3. **Backoff.** A `429` or `503` pauses every request to that provider for as
   long as `Retry-After` says, or with growing, jittered backoff. The pace then
   halves and recovers as requests succeed.
4. **Budget.** When a tracker reports how many requests are left
   (`X-RateLimit-Remaining` or `RateLimit-Remaining`), the status line shows
   it. Redmine has no such header unless a gateway in front of it adds one.

Writes (comments, status changes) skip the cache and clear the cached lists
of that provider.

## Code layout

```
src/
  cli.ts                 commands: the TUI, query, config
  config/                XDG paths, TOML loading, env interpolation
  core/                  domain types, query language, pacer, cache, transport
  providers/             the Provider interface, and redmine/
  tui/                   state, keymap, views
test/                    node:test suites; a fake Redmine for provider tests
site/                    the website
```

Providers are translators. They turn queries into requests and replies into
the model. Paging, caching and pacing belong to `core`, so every provider gets
them the same way.
