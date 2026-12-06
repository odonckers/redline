// Drives Redline against a real tracker with no terminal, printing screens.
// REDLINE_URL=... REDLINE_TOKEN=... node scripts/drive.ts "j j enter" ...
import { createTestApp } from "tui"
import { loadConfig } from "../src/config/config.ts"
import { pathsOf } from "../src/config/xdg.ts"
import { createWorkspace } from "../src/core/workspace.ts"
import { createController } from "../src/tui/app.ts"

const loaded = loadConfig(process.env)
if (!loaded.ok) throw new Error(loaded.errors.join("\n") || "no config")
let redraw = () => {}
const workspace = createWorkspace(loaded.config, { cacheDir: pathsOf(process.env).cache, onChange: () => redraw() })
const controller = createController(workspace, loaded.config, () => redraw(), () => console.log("[quit]"))
const columns = Number(process.env.COLUMNS_ ?? 130)
const app = createTestApp({ columns, rows: Number(process.env.ROWS_ ?? 30), view: (f) => controller.draw(f), keys: (k, f) => controller.keys(k, f) })
const rows = Number(process.env.ROWS_ ?? 30)
let flip = false
redraw = () => { flip = !flip; app.resize(columns, rows + (flip ? 1 : 0)); app.resize(columns, rows) }
controller.store.start()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
await wait(1500)
for (const step of process.argv.slice(2)) {
  for (const key of step.split(" ")) {
    if (key.startsWith("type:")) app.type(key.slice(5).replaceAll("_", " "))
    else if (key) app.press(key)
  }
  await wait(800)
  app.settle()
  console.log(`--- after: ${step}\n${app.screen().join("\n")}`)
}
if (process.argv.length <= 2) console.log(app.screen().join("\n"))
process.exit(0)
