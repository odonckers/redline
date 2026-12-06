import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export interface Entry {
  key: string
  /** When it was fetched, in milliseconds since the epoch. */
  at: number
  body: unknown
}

/**
 * Tracker answers by request, in memory and on disk, so the next start shows
 * the last answer at once. The disk copy is a convenience: when it can't be
 * written, Redline carries on with memory alone and says so once.
 */
export function createCache(directory: string | null, onWarning: (message: string) => void) {
  const memory = new Map<string, Entry>()
  let disk = directory

  function fileOf(key: string): string | null {
    if (disk === null) return null
    return join(disk, `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`)
  }

  function read(file: string): Entry | null {
    let text: string
    try {
      text = readFileSync(file, "utf8")
    } catch {
      return null
    }
    try {
      const entry = JSON.parse(text) as Partial<Entry>
      if (typeof entry.key === "string" && typeof entry.at === "number" && "body" in entry) {
        return { key: entry.key, at: entry.at, body: entry.body }
      }
    } catch {
      // A torn or foreign file: treat it as missing; the next answer replaces it.
    }
    return null
  }

  return {
    get(key: string): Entry | null {
      const known = memory.get(key)
      if (known) return known
      const file = fileOf(key)
      const entry = file ? read(file) : null
      if (entry && entry.key === key) {
        memory.set(key, entry)
        return entry
      }
      return null
    },

    set(key: string, body: unknown, at = Date.now()): void {
      const entry = { key, at, body }
      memory.set(key, entry)
      const file = fileOf(key)
      if (!file || disk === null) return
      try {
        // Replies hold private tracker data: only this user may read them.
        mkdirSync(disk, { recursive: true, mode: 0o700 })
        writeFileSync(file, JSON.stringify(entry), { mode: 0o600 })
      } catch (error) {
        onWarning(`Can't write the cache in ${disk}, so it lasts until you quit. (${String(error)})`)
        disk = null
      }
    },

    /** Forgets every answer whose key passes `test`. */
    drop(test: (key: string) => boolean): void {
      for (const key of [...memory.keys()]) if (test(key)) memory.delete(key)
      if (disk === null) return
      let files: string[]
      try {
        files = readdirSync(disk)
      } catch {
        return
      }
      for (const name of files) {
        const file = join(disk, name)
        const entry = read(file)
        if (!entry || test(entry.key)) rmSync(file, { force: true })
      }
    },
  }
}

export type Cache = ReturnType<typeof createCache>
