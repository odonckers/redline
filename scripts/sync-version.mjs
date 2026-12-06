#!/usr/bin/env node
// Runs from \`npm version\`: puts the package's version in src/version.ts,
// which the native binary can't read from package.json.
import { readFileSync, writeFileSync } from "node:fs"

const { version } = JSON.parse(readFileSync("package.json", "utf8"))
writeFileSync("src/version.ts", `export const VERSION = ${JSON.stringify(version)}\n`)
