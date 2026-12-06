---
title: Queries
order: 3
description: The Redline query language. One set of terms filters, sorts, and searches every tracker.
---

# Queries

A query is a list of terms separated by spaces. A term with a field, such as `status:open`, filters. Any other word searches the text.

```text
assignee:me status:open sort:-updated
```

Press `s` to open the query bar, type a query, and press `Enter`. Save queries you run often as [views](../configuration/#views).

<figure class="shot shot--doc">
<picture>
<source srcset="{{root}}assets/shots/query-light.png" media="(prefers-color-scheme: light)">
<img src="{{root}}assets/shots/query-dark.png" width="1360" height="720" alt="Redline after the query kind:bug status:any sort:-updated. The list shows nineteen issues with status, title, assignee and age. Rejected and closed items are dimmed." loading="lazy" decoding="async">
</picture>
<figcaption>The query <code>kind:bug status:any sort:-updated</code> in Redline.</figcaption>
</figure>

## Terms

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
| `updated:>-7d` | Updated in the last seven days. See [dates](#dates) |
| `created:` `due:` | Date filters, written like `updated:` |
| `sort:-updated` | Sort by `updated`, `created`, `priority`, `due` or `id`. A leading `-` sorts newest or highest first |
| `-kind:bug` | A leading `-` negates any filter |
| `raw:status_id=3` | Passed to the tracker untouched |
| `login page` | Free text. Searches titles and descriptions |

Put a value with a space in double quotes: `milestone:"Release 2"`.

## Statuses

Every status has a category: `backlog`, `todo`, `active`, `done`, or `canceled`. Lists, colours, and the `status:open` filter use the category, not the name, so `status:open` means the same thing on every tracker.

## Dates

`updated:`, `created:`, and `due:` take a comparison and a date.

| Part | Values |
| --- | --- |
| Comparison | `>`, `<`, `>=`, `<=` |
| Date | `2026-11-01`, a relative date such as `-7d` or `-2w`, `today`, or `yesterday` |

```text
updated:>-7d
due:<=today
created:>=2026-11-01
```

## Where a query runs

A provider runs every term it can on the tracker's server. When it can't run a term, Redline applies that term to the pages it already loaded. The list then shows a `≈` mark, because items on pages that are not loaded yet could also match.

`raw:` skips the query language. Redline sends the term to the tracker as it is, for a filter that only one tracker has.

## Filter or query

Redline has two ways to narrow a list.

| Key | Does | Network |
| --- | --- | --- |
| `/` | Filters the loaded list as you type | No requests |
| `s` | Runs a query on the tracker | Asks the tracker |

Use `/` to find something on screen. Use `s` when you want a different set of items.

## From a shell

`redline query` runs a query without the interface and prints the items as a table:

```sh
$ redline query 'assignee:me status:open'
```

Add `--json` for JSON. Two more options:

| Option | Does |
| --- | --- |
| `--provider <name>` | Pick a provider. The default is the config's default |
| `--limit <n>` | Stop after `n` items. The default is 50 |

## Examples

| Query | Finds |
| --- | --- |
| `assignee:me status:open` | Everything open on your plate |
| `kind:bug updated:>-7d status:open` | Open bugs that changed this week |
| `milestone:"2.0" sort:priority` | The 2.0 milestone in priority order |
| `assignee:none -kind:epic project:web` | Unassigned work in `web`, without epics |
| `parent:123 status:any` | Every child of item 123 |
