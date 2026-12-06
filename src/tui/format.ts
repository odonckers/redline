const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** How long ago, in at most four characters: `now`, `5m`, `3h`, `6d`, `Nov 3`... */
export function ago(iso: string, now = Date.now()): string {
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ""
  const passed = now - time
  if (passed < MINUTE) return "now"
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)}m`
  if (passed < DAY) return `${Math.floor(passed / HOUR)}h`
  if (passed < 30 * DAY) return `${Math.floor(passed / DAY)}d`
  const date = new Date(time)
  const day = `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`
  return new Date(now).getUTCFullYear() === date.getUTCFullYear() ? day : String(date.getUTCFullYear())
}

/** A date and time for people: `2026-12-06 14:05`, in the local zone. */
export function when(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Seconds until a time, rounded up. */
export function secondsUntil(time: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((time - now) / 1000))
}
