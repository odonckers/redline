import type { Source, Store } from "./state.ts"

export interface Command {
  /** What `:` accepts for it; the first is the usual one. */
  names: string[]
  usage: string
  help: string
  run: (argument: string, store: Store, quit: () => void) => void
}

/** Opens the first source row that `pick` accepts, or says there's none. */
function openSource(store: Store, kind: string, argument: string, pick: (source: Source, wanted: string) => boolean): void {
  const wanted = argument.toLowerCase()
  const rows = store.state.rows
  const found = rows.find((row) => row.kind === "source" && pick(row.source, wanted))
  if (found?.kind !== "source") return store.say(`There's no ${kind} called "${argument}".`, "error")
  store.state.filters.sidebar = ""
  store.state.sidebarCursor = rows.indexOf(found)
  void store.load(found.source)
  store.state.pane = "list"
}

/** Every `:` command, once: the help screen is drawn from this table too. */
export const COMMANDS: readonly Command[] = [
  { names: ["q", "q!", "quit"], usage: ":q", help: "Quit", run: (_, __, quit) => quit() },
  {
    names: ["view"],
    usage: ":view <name>",
    help: "Open a view or project by name",
    run: (argument, store) => openSource(store, "view", argument, (source, wanted) => source.label.toLowerCase().startsWith(wanted)),
  },
  {
    names: ["provider"],
    usage: ":provider <name>",
    help: "Open a provider's items",
    run: (argument, store) => openSource(store, "provider", argument, (source, wanted) => source.id === `${wanted}:mine`),
  },
  {
    names: ["open"],
    usage: ":open <id>",
    help: "Open an item by its number",
    run(argument, store) {
      const id = argument.replace(/^#/, "")
      if (!/^\d+$/.test(id)) return store.say("Try :open 123", "error")
      void store.load(store.sourceFor(`id:${id}`)).then(() => {
        const item = store.visibleItems()[0]
        if (!item) return store.say(`Couldn't find #${id}.`, "error")
        void store.openItem(item)
        store.state.pane = "detail"
      })
    },
  },
  { names: ["reload"], usage: ":reload", help: "Reload what's on screen", run: (_, store) => store.reload() },
  {
    names: ["cache"],
    usage: ":cache clear",
    help: "Forget everything cached",
    run: (argument, store) => (argument === "clear" ? store.clearCache() : store.say("Try :cache clear", "error")),
  },
  {
    names: ["help"],
    usage: ":help",
    help: "Show the keys",
    run: (_, store) => {
      store.state.overlay = { kind: "help", scroll: 0 }
    },
  },
]
