import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { matchItem, parseQuery, printQuery, resolveDate } from "../src/core/query.ts"
import type { Item, ProviderName } from "../src/core/types.ts"

const now = new Date("2026-12-06T12:00:00Z")

function parse(source: string) {
  const parsed = parseQuery(source, now)
  assert.ok(parsed.ok, parsed.ok ? "" : parsed.error)
  return parsed.query
}

const item: Item = {
  provider: "work" as ProviderName,
  id: "12",
  ref: "#12",
  title: "Login page breaks on Safari",
  kind: "bug",
  kindName: "Bug",
  status: { id: "2", name: "In Progress", category: "active" },
  priority: { name: "High", rank: 2 },
  assignee: { id: "5", name: "Dana Developer" },
  author: { id: "7", name: "Sam" },
  project: { id: "1", name: "Web" },
  milestone: { id: "3", name: "2.0" },
  parentId: "4",
  created: "2026-11-01T10:00:00Z",
  updated: "2026-12-04T10:00:00Z",
  due: null,
  url: "https://example.test/issues/12",
}

const context = { me: "5", projectTree: () => null }

describe("parseQuery", () => {
  test("reads a leading # on a number as the number", () => {
    assert.equal(printQuery(parse("parent:#4 id:#12 assignee:#5")), "parent:4 id:12 assignee:5")
  })

  test("reads fields, negation, sort, raw terms and free text", () => {
    const query = parse('status:open -kind:bug milestone:"Release 2" sort:-updated raw:query_id=4 login page')
    assert.deepEqual(query.filters, [
      { field: "status", op: "=", value: "open", negate: false },
      { field: "kind", op: "=", value: "bug", negate: true },
      { field: "milestone", op: "=", value: "Release 2", negate: false },
    ])
    assert.deepEqual(query.sort, { field: "updated", desc: true })
    assert.deepEqual(query.raw, [["query_id", "4"]])
    assert.equal(query.text, "login page")
  })

  test("resolves relative dates to days", () => {
    assert.deepEqual(parse("updated:>-7d").filters[0], { field: "updated", op: ">", value: "2026-11-29", negate: false })
    assert.equal(resolveDate("today", now), "2026-12-06")
    assert.equal(resolveDate("yesterday", now), "2026-12-05")
    assert.equal(resolveDate("-2w", now), "2026-11-22")
    assert.equal(resolveDate("soon", now), null)
  })

  test("explains what's wrong", () => {
    for (const [source, wanted] of [
      ['milestone:"open', /quote/],
      ["kind:widget", /isn't a kind/],
      ["updated:>tuesday", /isn't a date/],
      ["sort:colour", /Can't sort/],
      ["raw:nothing", /raw:name=value/],
    ] as const) {
      const parsed = parseQuery(source, now)
      assert.equal(parsed.ok, false, source)
      if (!parsed.ok) assert.match(parsed.error, wanted)
    }
  })

  test("treats unknown fields and URLs as text", () => {
    assert.equal(parse("https://example.test colour:red").text, "https://example.test colour:red")
  })

  test("prints a query that parses back the same", () => {
    const query = parse('assignee:me -status:closed milestone:"Release 2" due:<=2026-12-31 sort:priority hello')
    assert.deepEqual(parse(printQuery(query)), query)
  })
})

describe("matchItem", () => {
  const matches = (source: string) => matchItem(parse(source).filters, item, context)

  test("matches status by category, name and openness", () => {
    assert.ok(matches("status:open"))
    assert.ok(matches("status:active"))
    assert.ok(matches('status:"in progress"'))
    assert.ok(!matches("status:closed"))
    assert.ok(matches("-status:closed"))
  })

  test("matches people, kinds, milestones and dates", () => {
    assert.ok(matches("assignee:me author:sam kind:bug milestone:2.0 priority:high parent:#4 id:12"))
    assert.ok(!matches("assignee:none"))
    assert.ok(matches("updated:>-7d created:<2026-11-02"))
    assert.ok(!matches("due:<today"))
  })
})
