import { TrackerError } from "./errors.ts"

/**
 * Small readers for JSON from a tracker. A reply that doesn't have the shape
 * Redline expects fails here, at the edge, with a message naming the field.
 */

type Json = Record<string, unknown>

function fail(what: string): never {
  throw new TrackerError("bad-reply", `The tracker's reply has no usable ${what}.`)
}

export function record(value: unknown, what: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(what)
  return value as Json
}

export function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) fail(what)
  return value
}

export function text(value: unknown, what: string): string {
  if (typeof value === "string") return value
  if (typeof value === "number") return String(value)
  fail(what)
}

export function maybeText(value: unknown): string | null {
  if (typeof value === "string") return value
  if (typeof value === "number") return String(value)
  return null
}

export function number(value: unknown, what: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  fail(what)
}

export function maybeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

export function maybeRecord(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null
}
