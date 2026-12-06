---
title: Configuration
nav: Config
order: 2
description: Where Redline looks for config.toml, every setting it reads, and how tokens come from environment variables.
---

# Configuration

Redline reads one TOML file. Tokens never go in it. They come from environment variables.

## Where the file lives

Redline reads `$XDG_CONFIG_HOME/redline/config.toml`. When `XDG_CONFIG_HOME` is unset, that is `~/.config/redline/config.toml`, on macOS too.

To use another file, set `REDLINE_CONFIG` to its path.

With no config file, `REDLINE_URL` and `REDLINE_TOKEN` define one Redmine provider called `redmine`.

## A full example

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
per_minute = 60                       # requests started a minute
at_once = 2                           # requests in flight

[providers.work.kinds]                # tracker name = Redline kind
Epic = "epic"
"User story" = "story"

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

## Top level

| Setting | Means |
| --- | --- |
| `default` | The provider Redline opens on. When unset, Redline opens on the first provider in the file. |

## Providers

Each `[providers.<name>]` table is one tracker. The name is yours to choose, such as `work` or `home`. Commands and views refer to the provider by this name.

| Setting | Means |
| --- | --- |
| `kind` | The tracker type. `redmine` is the only kind today. |
| `url` | The address of the tracker. |
| `token_env` | The environment variable that holds the token. Defaults to `REDLINE_<NAME>_TOKEN`, with the provider's name in upper case. |
| `headers` | Extra HTTP headers to send, for a gateway that wants them. |
| `limits.per_minute` | The most requests Redline starts in a minute. |
| `limits.at_once` | The most requests Redline has in flight at the same time. |
| `kinds` | Maps tracker names to Redline kinds. |

The `limits` settings control the pacer. [Rate limits](../rate-limits/) explains how it works.

### Kinds

Redmine admins name their own trackers. Redline maps each tracker name to one of five kinds: `theme`, `epic`, `story`, `task`, or `bug`. The mapping goes by name and has defaults. Add a `kinds` table to change it:

```toml
[providers.work.kinds]
Epic = "epic"
"User story" = "story"
```

Quote a tracker name that has a space in it.

## Views

A view is a saved query. Views show in the sidebar. Open one with `Enter`, or with `:view <name>`.

| Setting | Means |
| --- | --- |
| `name` | The name in the sidebar. |
| `query` | A query in the [query language](../queries/). |
| `provider` | Runs the view on this provider only. |

## Environment variables in strings

Any string can use `${VAR}`. Redline replaces it with the value of the environment variable `VAR`. If the variable is not set, Redline stops with an error that names it.

```toml
url = "${HOME_REDMINE_URL}"
```

Use this for anything you keep out of the file: a URL, a user name, or a header.

## The cache

Redline keeps answers from the tracker in `$XDG_CACHE_HOME/redline`, which is `~/.cache/redline` when `XDG_CACHE_HOME` is unset. Deleting the cache is always safe. You can also clear it from inside Redline with `:cache clear`.
