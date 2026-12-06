import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { CONFIG_TEMPLATE, loadConfig, parseConfig, tokenEnvOf } from "../src/config/config.ts"
import { pathsOf } from "../src/config/xdg.ts"

const FULL = `
default = "home"

[providers.work]
kind = "redmine"
url = "https://redmine.example.com"

[providers.work.headers]
X-Redmine-Username = "\${WORK_USER}"

[providers.work.limits]
per_minute = 30
at_once = 50

[providers.work.kinds]
"User story" = "story"

[providers.work.statuses]
Resolved = "done"

[providers.home]
url = "\${HOME_URL}/redmine"
token_env = "HOME_KEY"

[[views]]
name = "Bugs"
query = "kind:bug status:open"

[[views]]
name = "Home bugs"
provider = "home"
query = "kind:bug"
`

describe("parseConfig", () => {
  test("reads providers, views and env interpolation", () => {
    const loaded = parseConfig(FULL, "config.toml", {
      WORK_USER: "dana",
      HOME_URL: "https://home.test",
      REDLINE_WORK_TOKEN: "abc",
      HOME_KEY: "def",
    })
    assert.ok(loaded.ok, loaded.ok ? "" : loaded.errors.join("\n"))
    const { config } = loaded
    assert.equal(config.defaultProvider, "home")
    const [work, home] = config.providers
    assert.equal(work?.token, "abc")
    assert.deepEqual(work?.headers, { "X-Redmine-Username": "dana" })
    assert.deepEqual(work?.limits, { perMinute: 30, atOnce: 8 })
    assert.deepEqual(work?.kinds, { "user story": "story" })
    assert.deepEqual(work?.statuses, { resolved: "done" })
    assert.equal(home?.url.href, "https://home.test/redmine")
    assert.equal(home?.tokenEnv, "HOME_KEY")
    assert.deepEqual(config.views.map((view) => view.provider), [null, "home"])
  })

  test("a provider without its token is kept, with the fix in words", () => {
    const loaded = parseConfig(`[providers.my-work]\nurl = "https://x.test"`, "c", {})
    assert.ok(loaded.ok)
    assert.equal(loaded.config.providers[0]?.token, null)
    assert.match(loaded.config.providers[0]?.problem ?? "", /export REDLINE_MY_WORK_TOKEN=/)
  })

  test("lists every problem at once", () => {
    const loaded = parseConfig(
      `colour = "red"\n[providers.work]\nkind = "jira"\n[providers.home]\nurl = "\${NOPE}"\ntypo = 1\n[[views]]\nname = "x"\nprovider = "ghost"\nquery = ""`,
      "c",
      {},
    )
    assert.equal(loaded.ok, false)
    if (loaded.ok) return
    const all = loaded.errors.join("\n")
    assert.match(all, /colour/)
    assert.match(all, /supports redmine/)
    assert.match(all, /NOPE isn't set/)
    assert.match(all, /typo/)
    assert.match(all, /ghost/)
  })

  test("the starting template is valid once its token is set", () => {
    const loaded = parseConfig(CONFIG_TEMPLATE, "c", { REDLINE_WORK_TOKEN: "x" })
    assert.ok(loaded.ok, loaded.ok ? "" : loaded.errors.join("\n"))
  })

  test("names token variables after the provider", () => {
    assert.equal(tokenEnvOf("work"), "REDLINE_WORK_TOKEN")
    assert.equal(tokenEnvOf("side-gig.2"), "REDLINE_SIDE_GIG_2_TOKEN")
  })
})

describe("loadConfig and paths", () => {
  test("follows XDG variables, ignoring relative ones", () => {
    const paths = pathsOf({ HOME: "/home/dana", XDG_CONFIG_HOME: "/cfg", XDG_CACHE_HOME: "relative" })
    assert.equal(paths.config, "/cfg/redline/config.toml")
    assert.equal(paths.cache, "/home/dana/.cache/redline")
    assert.equal(paths.state, "/home/dana/.local/state/redline")
    assert.equal(pathsOf({ HOME: "/h", REDLINE_CONFIG: "/x.toml" }).config, "/x.toml")
  })

  test("reads the file when there is one", () => {
    const dir = mkdtempSync(join(tmpdir(), "redline-"))
    writeFileSync(join(dir, "c.toml"), `[providers.work]\nurl = "https://x.test"`)
    const loaded = loadConfig({ REDLINE_CONFIG: join(dir, "c.toml"), REDLINE_WORK_TOKEN: "t" })
    assert.ok(loaded.ok)
    assert.equal(loaded.config.file, join(dir, "c.toml"))
  })

  test("falls back to REDLINE_URL and REDLINE_TOKEN, else says there's no config", () => {
    const env = { REDLINE_CONFIG: "/nowhere/config.toml" }
    const fallback = loadConfig({ ...env, REDLINE_URL: "https://r.test", REDLINE_TOKEN: "t" })
    assert.ok(fallback.ok)
    assert.equal(fallback.config.providers[0]?.name, "redmine")
    assert.equal(fallback.config.providers[0]?.token, "t")
    const none = loadConfig(env)
    assert.ok(!none.ok && none.missing)
  })
})
