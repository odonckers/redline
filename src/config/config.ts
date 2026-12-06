import { existsSync, readFileSync } from "node:fs"
import { parse as parseToml } from "smol-toml"
import { clampLimits, DEFAULT_LIMITS, type Limits } from "../core/pacer.ts"
import { KINDS, type Kind, type ProviderName, STATUS_CATEGORIES, type StatusCategory } from "../core/types.ts"
import { pathsOf } from "./xdg.ts"

type Env = Record<string, string | undefined>

export const PROVIDER_KINDS = ["redmine"] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export interface ProviderConfig {
  name: ProviderName
  kind: ProviderKind
  url: URL
  /** The variable the token comes from. */
  tokenEnv: string
  /** Null when the variable isn't set: see `problem`. */
  token: string | null
  headers: Record<string, string>
  limits: Limits
  kinds: Record<string, Kind>
  statuses: Record<string, StatusCategory>
  /** Why this provider can't be used now, such as a variable that isn't set. */
  problem: string | null
}

export interface ViewConfig {
  name: string
  /** Null: the view runs on every provider. */
  provider: ProviderName | null
  query: string
}

export interface Config {
  /** The file it came from; null when it came from REDLINE_URL alone. */
  file: string | null
  defaultProvider: ProviderName
  providers: ProviderConfig[]
  views: ViewConfig[]
}

export type Loaded =
  | { ok: true; config: Config }
  | { ok: false; file: string; missing: boolean; errors: string[] }

export function tokenEnvOf(name: string): string {
  return `REDLINE_${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_TOKEN`
}

type Table = Record<string, unknown>

function isTable(value: unknown): value is Table {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

/** Reads one config file's worth of values, collecting every problem rather than stopping at the first. */
function reader(env: Env, errors: string[]) {
  function interpolate(value: string, where: string): string {
    return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => {
      const found = env[name]
      if (found === undefined) {
        errors.push(`${where} uses \${${name}}, but ${name} isn't set.`)
        return ""
      }
      return found
    })
  }

  return {
    string(table: Table, key: string, where: string): string | null {
      const value = table[key]
      if (value === undefined) return null
      if (typeof value !== "string") {
        errors.push(`${where}.${key} should be a string in quotes.`)
        return null
      }
      return interpolate(value, `${where}.${key}`)
    },
    number(table: Table, key: string, where: string): number | null {
      const value = table[key]
      if (value === undefined) return null
      if (typeof value !== "number" || !(value > 0)) {
        errors.push(`${where}.${key} should be a number above 0.`)
        return null
      }
      return value
    },
    table(table: Table, key: string, where: string): Table {
      const value = table[key]
      if (value === undefined) return {}
      if (!isTable(value)) {
        errors.push(`${where}.${key} should be a table, like [${where}.${key}].`)
        return {}
      }
      return value
    },
    only(table: Table, keys: readonly string[], where: string): void {
      for (const key of Object.keys(table)) {
        if (!keys.includes(key)) errors.push(`${where} has "${key}", which Redline doesn't know. It knows ${keys.join(", ")}.`)
      }
    },
    interpolate,
  }
}

function parseProvider(name: string, raw: unknown, env: Env, errors: string[]): ProviderConfig | null {
  const where = `providers.${name}`
  if (!isTable(raw)) {
    errors.push(`[${where}] should be a table.`)
    return null
  }
  const read = reader(env, errors)
  read.only(raw, ["kind", "url", "token_env", "headers", "limits", "kinds", "statuses"], where)
  const kind = read.string(raw, "kind", where) ?? "redmine"
  if (!(PROVIDER_KINDS as readonly string[]).includes(kind)) {
    errors.push(`${where}.kind is "${kind}". Redline supports ${PROVIDER_KINDS.join(", ")}.`)
    return null
  }
  const urlText = read.string(raw, "url", where)
  let url: URL | null = null
  if (urlText === null) errors.push(`${where} needs a url, like url = "https://redmine.example.com".`)
  else if (urlText !== "") {
    try {
      url = new URL(urlText)
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error()
    } catch {
      errors.push(`${where}.url "${urlText}" isn't a web address.`)
      url = null
    }
  }

  const headers: Record<string, string> = {}
  const rawHeaders = read.table(raw, "headers", where)
  for (const key of Object.keys(rawHeaders)) {
    const value = read.string(rawHeaders, key, `${where}.headers`)
    if (value !== null) headers[key] = value
  }

  const rawLimits = read.table(raw, "limits", where)
  read.only(rawLimits, ["per_minute", "at_once"], `${where}.limits`)
  const limits = clampLimits({
    perMinute: read.number(rawLimits, "per_minute", `${where}.limits`) ?? DEFAULT_LIMITS.perMinute,
    atOnce: read.number(rawLimits, "at_once", `${where}.limits`) ?? DEFAULT_LIMITS.atOnce,
  })

  const kinds: Record<string, Kind> = {}
  const rawKinds = read.table(raw, "kinds", where)
  for (const key of Object.keys(rawKinds)) {
    const value = rawKinds[key]
    if (typeof value === "string" && (KINDS as readonly string[]).includes(value)) kinds[key.toLowerCase()] = value as Kind
    else errors.push(`${where}.kinds."${key}" should be one of ${KINDS.join(", ")}.`)
  }

  const statuses: Record<string, StatusCategory> = {}
  const rawStatuses = read.table(raw, "statuses", where)
  for (const key of Object.keys(rawStatuses)) {
    const value = rawStatuses[key]
    if (typeof value === "string" && (STATUS_CATEGORIES as readonly string[]).includes(value)) {
      statuses[key.toLowerCase()] = value as StatusCategory
    } else errors.push(`${where}.statuses."${key}" should be one of ${STATUS_CATEGORIES.join(", ")}.`)
  }

  const tokenEnv = read.string(raw, "token_env", where) ?? tokenEnvOf(name)
  const token = env[tokenEnv]?.trim() || null
  if (!url) return null
  return {
    name: name as ProviderName,
    kind: kind as ProviderKind,
    url,
    tokenEnv,
    token,
    headers,
    limits,
    kinds,
    statuses,
    problem: token ? null : `${tokenEnv} isn't set. Add \`export ${tokenEnv}=<your API key>\` to your shell profile.`,
  }
}

export function parseConfig(source: string, file: string, env: Env): Loaded {
  let raw: Table
  try {
    raw = parseToml(source) as Table
  } catch (error) {
    return { ok: false, file, missing: false, errors: [String(error instanceof Error ? error.message : error)] }
  }
  const errors: string[] = []
  const read = reader(env, errors)
  read.only(raw, ["default", "providers", "views"], "The config")

  const providers: ProviderConfig[] = []
  const rawProviders = read.table(raw, "providers", "providers")
  for (const name of Object.keys(rawProviders)) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) {
      errors.push(`The provider name "${name}" should use only letters, digits, - and _.`)
      continue
    }
    const provider = parseProvider(name, rawProviders[name], env, errors)
    if (provider) providers.push(provider)
  }
  if (providers.length === 0 && errors.length === 0) {
    errors.push(`Add a provider, like [providers.work] with kind = "redmine" and a url.`)
  }

  const names = new Set(providers.map((provider) => provider.name as string))
  const views: ViewConfig[] = []
  const rawViews = raw.views ?? []
  if (!Array.isArray(rawViews)) errors.push(`Write views as [[views]] tables.`)
  else {
    rawViews.forEach((view: unknown, index) => {
      const where = `views[${index + 1}]`
      if (!isTable(view)) return errors.push(`${where} should be a [[views]] table.`)
      read.only(view, ["name", "provider", "query"], where)
      const name = read.string(view, "name", where)
      const query = read.string(view, "query", where)
      const provider = read.string(view, "provider", where)
      if (!name || query === null) return errors.push(`${where} needs a name and a query.`)
      if (provider !== null && !names.has(provider)) return errors.push(`${where} names provider "${provider}", which isn't configured.`)
      views.push({ name, query, provider: provider as ProviderName | null })
    })
  }

  const wanted = read.string(raw, "default", "default")
  if (wanted !== null && !names.has(wanted)) errors.push(`default is "${wanted}", which isn't a configured provider.`)
  if (errors.length > 0) return { ok: false, file, missing: false, errors }
  const first = providers[0]
  if (!first) return { ok: false, file, missing: false, errors: ["No providers."] }
  return {
    ok: true,
    config: { file, defaultProvider: (wanted ?? first.name) as ProviderName, providers, views },
  }
}

/** The config from its file, or from REDLINE_URL and REDLINE_TOKEN when there's no file. */
export function loadConfig(env: Env): Loaded {
  const file = pathsOf(env).config
  if (existsSync(file)) return parseConfig(readFileSync(file, "utf8"), file, env)
  if (env.REDLINE_URL) {
    const source = `[providers.redmine]\nkind = "redmine"\nurl = ${JSON.stringify(env.REDLINE_URL)}\ntoken_env = "REDLINE_TOKEN"\n`
    const loaded = parseConfig(source, file, env)
    return loaded.ok ? { ok: true, config: { ...loaded.config, file: null } } : loaded
  }
  return { ok: false, file, missing: true, errors: [] }
}

export const CONFIG_TEMPLATE = `# Redline config. Docs: https://odonckers.github.io/redline/configuration/
#
# Tokens never go in this file. Each provider reads its token from an
# environment variable: REDLINE_<NAME>_TOKEN unless token_env says otherwise.
# Any string can use \${VAR} to read an environment variable.

# default = "work"

[providers.work]
kind = "redmine"
url = "https://redmine.example.com"
# token_env = "REDLINE_WORK_TOKEN"

# Extra headers a gateway in front of Redmine wants.
# [providers.work.headers]
# X-Redmine-Username = "\${USER}"

# How hard Redline may use the server.
# [providers.work.limits]
# per_minute = 60
# at_once = 2

# Tracker names mapped to Redline kinds: theme, epic, story, task, bug.
# [providers.work.kinds]
# "User story" = "story"

# Status names mapped to categories: backlog, todo, active, done, canceled.
# [providers.work.statuses]
# Resolved = "done"

# [[views]]
# name = "Bugs this week"
# query = "kind:bug updated:>-7d status:open"
`
