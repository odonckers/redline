import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { VERSION } from "../src/version.ts"

test("the version in src/version.ts matches package.json (npm version keeps them in step)", () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
  assert.equal(VERSION, version)
})
