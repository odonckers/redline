export type TrackerErrorKind =
  | "auth"
  | "forbidden"
  | "not-found"
  | "rejected"
  | "rate-limited"
  | "server"
  | "network"
  | "bad-reply"

/** Something a tracker said no to, or never answered, in words a person can act on. */
export class TrackerError extends Error {
  readonly kind: TrackerErrorKind
  readonly status: number | null

  constructor(kind: TrackerErrorKind, message: string, status: number | null = null) {
    super(message)
    this.name = "TrackerError"
    this.kind = kind
    this.status = status
  }
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
