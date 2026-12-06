import type { Key } from "tui"

export type Action =
  | "down"
  | "up"
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "halfDown"
  | "halfUp"
  | "open"
  | "back"
  | "filter"
  | "nextMatch"
  | "prevMatch"
  | "query"
  | "command"
  | "reload"
  | "comment"
  | "status"
  | "assignMe"
  | "browser"
  | "copy"
  | "help"
  | "quit"

export interface Binding {
  /** Key sequences, each key as `keyName` gives it: `j`, `down`, `ctrl+d`, `g g`. */
  keys: string[]
  action: Action
  help: string
  /** Whether a count before it (`5j`) repeats it. */
  counts?: boolean
}

/** Every key, once: the help screen is drawn from this table too. */
export const BINDINGS: readonly Binding[] = [
  { keys: ["j", "down"], action: "down", help: "Move down", counts: true },
  { keys: ["k", "up"], action: "up", help: "Move up", counts: true },
  { keys: ["h", "left", "shift+tab"], action: "left", help: "Pane to the left" },
  { keys: ["l", "right", "tab"], action: "right", help: "Pane to the right" },
  { keys: ["g g", "home"], action: "top", help: "First row" },
  { keys: ["G", "end"], action: "bottom", help: "Last row" },
  { keys: ["ctrl+d", "pagedown"], action: "halfDown", help: "Half a page down", counts: true },
  { keys: ["ctrl+u", "pageup"], action: "halfUp", help: "Half a page up", counts: true },
  { keys: ["enter"], action: "open", help: "Open what's under the cursor" },
  { keys: ["escape"], action: "back", help: "Close, or go back a pane" },
  { keys: ["/"], action: "filter", help: "Filter what's loaded (no requests)" },
  { keys: ["n"], action: "nextMatch", help: "Next match" },
  { keys: ["N"], action: "prevMatch", help: "Previous match" },
  { keys: ["s"], action: "query", help: "Query the tracker" },
  { keys: [":"], action: "command", help: "Command line" },
  { keys: ["r"], action: "reload", help: "Reload from the tracker" },
  { keys: ["c"], action: "comment", help: "Comment on the item" },
  { keys: ["t"], action: "status", help: "Change the item's status" },
  { keys: ["a"], action: "assignMe", help: "Assign the item to you" },
  { keys: ["o"], action: "browser", help: "Open in the browser" },
  { keys: ["y"], action: "copy", help: "Copy the item's link" },
  { keys: ["?"], action: "help", help: "Show the keys" },
  { keys: ["q", "ctrl+c"], action: "quit", help: "Quit" },
]

/** A key as bindings name it: the character for text, else `ctrl+`, `shift+` and the key's name. */
export function keyName(key: Key): string {
  if (key.name === "char" && !key.ctrl && !key.alt) return key.text
  const base = key.name === "char" ? key.text.toLowerCase() : key.name
  return [key.ctrl ? "ctrl" : "", key.alt ? "alt" : "", key.shift && key.name !== "char" ? "shift" : "", base]
    .filter(Boolean)
    .join("+")
}

export type Resolved =
  | { kind: "action"; action: Action; count: number }
  | { kind: "pending" }
  | { kind: "none" }

/**
 * Turns keys into actions, the Vim way: a count before a key repeats it,
 * and a key that starts a sequence (`g` of `g g`) waits for the next.
 */
export function createKeymap(bindings: readonly Binding[] = BINDINGS) {
  const table = new Map<string, Binding>()
  const prefixes = new Set<string>()
  for (const binding of bindings) {
    for (const sequence of binding.keys) {
      table.set(sequence, binding)
      const parts = sequence.split(" ")
      for (let i = 1; i < parts.length; i++) prefixes.add(parts.slice(0, i).join(" "))
    }
  }
  let pending: string[] = []
  let count = ""

  return {
    press(name: string): Resolved {
      if (pending.length === 0 && /^[0-9]$/.test(name) && (count !== "" || name !== "0")) {
        count += name
        return { kind: "pending" }
      }
      const sequence = [...pending, name].join(" ")
      const binding = table.get(sequence)
      if (binding) {
        const times = binding.counts && count !== "" ? Math.min(Number(count), 999) : 1
        pending = []
        count = ""
        return { kind: "action", action: binding.action, count: times }
      }
      if (prefixes.has(sequence)) {
        pending.push(name)
        return { kind: "pending" }
      }
      pending = []
      count = ""
      return { kind: "none" }
    },
    /** What's typed so far, for the status line: `5`, `g`. */
    pending(): string {
      return count + pending.join("")
    },
    reset(): void {
      pending = []
      count = ""
    },
  }
}
