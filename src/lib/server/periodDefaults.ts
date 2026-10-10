// What a month looks like before anything is saved for it. Reading a month
// (GET .../overview) never writes: a month with no record reads as this
// default, and the record is created only by the first write to it (saving
// costs, or closing it; see periods.service.ts). Every reader of the
// periods collection already treats a missing month exactly like this one
// (open, nothing entered). Kept free of imports so the tests can load it
// directly.

export type StoredPeriod = { id: string; [key: string]: unknown }

/** The fields a new month's record starts with (what reading a month used to write). */
export const NEW_PERIOD_FIELDS: Readonly<Record<string, unknown>> = Object.freeze({
  status: 'open',
  investmentSet: false,
  googleAdsSet: false,
  linkedinSet: false,
})

// A real calendar month id, 'YYYY-MM'. Only these get a default (and so can
// be created by a write); anything else stays "Period not found".
export function isMonthId(id: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(id)
}

export function defaultPeriod(id: string): StoredPeriod {
  return { id, ...NEW_PERIOD_FIELDS }
}

// The stored month, or the default for a valid month id with no record yet;
// null otherwise.
export function periodOrDefault(id: string, stored: StoredPeriod | null): StoredPeriod | null {
  if (stored) return stored
  return isMonthId(id) ? defaultPeriod(id) : null
}

// Every stored month, newest first, plus the one being viewed when it isn't
// stored yet: reading a month used to store it before the list was read, so
// the response's month list and its to-date figures included it.
export function withViewedPeriod<T extends { id: string }>(periods: T[], viewed: T): T[] {
  if (periods.some((p) => p.id === viewed.id)) return periods
  return [...periods, viewed].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
}
