#!/usr/bin/env node
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { CONFIG_TEMPLATE, type Config, loadConfig } from "./config/config.ts"
import { pathsOf } from "./config/xdg.ts"
import { errorText } from "./core/errors.ts"
import { parseQuery } from "./core/query.ts"
import type { ProviderName } from "./core/types.ts"
import { createWorkspace } from "./core/workspace.ts"
import { runTui } from "./tui/app.ts"
import { VERSION } from "./version.ts"

const HELP = `Redline ${VERSION}: your issue trackers in the terminal.

Usage:
  redline                         Open Redline
  redline query <terms> [options] Print the items a query finds
      --provider <name>           Which provider (default: the config's default)
      --json                      Print JSON instead of a table
      --limit <n>                 Stop after n items (default 50)
  redline config path             Print where the config file is
  redline config init             Write a starting config file
  redline config check            Check the config and the tokens it needs
  redline cache clear             Delete everything Redline cached
  redline --version               Print the version

Docs: https://odonckers.github.io/redline/`

const env = process.env
const paths = pathsOf(env)

function fail(message: string): never {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

function needConfig(): Config {
  const loaded = loadConfig(env)
  if (loaded.ok) return loaded.config
  if (loaded.missing) {
    fail(`Redline has no config yet. Run \`redline config init\` to write one at ${loaded.file},\nor set REDLINE_URL and REDLINE_TOKEN to try it with one Redmine.`)
  }
  fail(`The config in ${loaded.file} has problems:\n${loaded.errors.map((error) => `  - ${error}`).join("\n")}`)
}

function option(args: string[], name: string): string | null {
  const index = args.indexOf(name)
  if (index < 0) return null
  const value = args[index + 1]
  if (value === undefined) fail(`${name} needs a value.`)
  args.splice(index, 2)
  return value
}

function flag(args: string[], name: string): boolean {
  const index = args.indexOf(name)
  if (index >= 0) args.splice(index, 1)
  return index >= 0
}

// Local filters can skip most of a page, so a query could walk the whole tracker.
const MAX_PAGES = 20

async function query(args: string[]): Promise<void> {
  const providerName = option(args, "--provider")
  const limitText = option(args, "--limit")
  const json = flag(args, "--json")
  const limit = limitText === null ? 50 : Number(limitText)
  if (!(limit > 0)) fail("--limit should be a number above 0.")
  const parsed = parseQuery(args.join(" "))
  if (!parsed.ok) fail(parsed.error)
  const config = needConfig()
  const name = (providerName ?? config.defaultProvider) as ProviderName
  const workspace = createWorkspace(config, { cacheDir: paths.cache, onWarning: (message) => process.stderr.write(`${message}\n`) })
  const slot = workspace.slots.find((candidate) => candidate.name === name)
  if (!slot) fail(`There's no provider called ${name}.`)
  if (!slot.ready) fail(slot.problem)
  const items = []
  let approximate = false
  let cursor: string | null = null
  let pages = 0
  do {
    const results = await workspace.search(name, parsed.query, cursor)
    items.push(...results.items)
    approximate ||= results.approximate
    cursor = results.next
    pages += 1
  } while (cursor !== null && items.length < limit && pages < MAX_PAGES)
  if (cursor !== null && items.length < limit) {
    process.stderr.write(`Stopped after ${MAX_PAGES} pages to spare the tracker. Narrow the query to see more.\n`)
  }
  const shown = items.slice(0, limit)
  if (json) {
    process.stdout.write(`${JSON.stringify(shown, null, 2)}\n`)
    return
  }
  for (const item of shown) {
    process.stdout.write(`${item.ref.padEnd(7)} ${item.status.name.padEnd(12).slice(0, 12)} ${item.title}\n`)
  }
  if (approximate) process.stderr.write("≈ Some terms were matched on the loaded pages only.\n")
}

async function configCommand(args: string[]): Promise<void> {
  const [sub] = args
  if (sub === "path") {
    process.stdout.write(`${paths.config}\n`)
  } else if (sub === "init") {
    if (existsSync(paths.config)) fail(`${paths.config} already exists. Redline won't overwrite it.`)
    mkdirSync(dirname(paths.config), { recursive: true })
    writeFileSync(paths.config, CONFIG_TEMPLATE)
    process.stdout.write(`Wrote ${paths.config}. Set its url, then export the token it names in your shell profile.\n`)
  } else if (sub === "check") {
    const config = needConfig()
    const workspace = createWorkspace(config, { cacheDir: null })
    let failed = false
    for (const slot of workspace.slots) {
      if (!slot.ready) {
        failed = true
        process.stdout.write(`✗ ${slot.name}: ${slot.problem}\n`)
        continue
      }
      try {
        const me = await slot.provider.me()
        process.stdout.write(`✓ ${slot.name}: signed in to ${slot.provider.where} as ${me.name}\n`)
      } catch (error) {
        failed = true
        process.stdout.write(`✗ ${slot.name}: ${errorText(error)}\n`)
      }
    }
    if (failed) process.exit(1)
  } else {
    fail("Try `redline config path`, `redline config init` or `redline config check`.")
  }
}

async function main(args: string[]): Promise<void> {
  const [command, ...rest] = args
  switch (command) {
    case undefined:
      return runTui(needConfig(), paths)
    case "query":
      return query(rest)
    case "config":
      return configCommand(rest)
    case "cache":
      if (rest[0] !== "clear") fail("Try `redline cache clear`.")
      rmSync(paths.cache, { recursive: true, force: true })
      process.stdout.write(`Cleared ${paths.cache}\n`)
      return
    case "--version":
    case "-v":
      process.stdout.write(`${VERSION}\n`)
      return
    case "--help":
    case "-h":
    case "help":
      process.stdout.write(`${HELP}\n`)
      return
    default:
      fail(`Redline doesn't know "${command}".\n\n${HELP}`)
  }
}

main(process.argv.slice(2)).catch((error: unknown) => fail(errorText(error)))
