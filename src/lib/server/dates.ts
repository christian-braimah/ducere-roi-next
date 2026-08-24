// Small helpers for normalizing between Firestore Timestamps, JS Dates, and
// ISO date strings, since costs/returns records can carry any of the three
// depending on whether they came straight off a Firestore snapshot or from
// request input.

type TimestampLike = { toDate: () => Date }

function hasToDate(value: unknown): value is TimestampLike {
  return typeof value === 'object' && value !== null && typeof (value as TimestampLike).toDate === 'function'
}

// Normalizes any of: null/undefined, a JS Date, a Firestore Timestamp
// (duck-typed via its `.toDate()` method), or a string/number date-like
// value, into a plain JS Date (or null if it can't be parsed).
export function toDate(value: unknown): Date | null {
  if (value == null) return null
  if (value instanceof Date) return value
  if (hasToDate(value)) return value.toDate()
  const date = new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? null : date
}

// Used by route handlers to serialize Firestore-stored occurredAt values
// (which come back as Firestore Timestamps) into ISO strings for the API
// response, since Timestamps aren't valid JSON.
export function toIsoString(value: unknown): string | null {
  const date = toDate(value)
  return date ? date.toISOString() : null
}
