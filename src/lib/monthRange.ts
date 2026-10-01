export type MonthRange = { from: string; to: string }

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function lastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

// Calendar month containing `now`, as ISO dates in UTC. Overview periods
// use the same bounds.
export function currentMonthRange(now = new Date()): MonthRange {
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth() + 1
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDay(year, month))}` }
}

export function monthRangeFromId(periodId: string): MonthRange {
  const [year, month] = periodId.split('-').map(Number)
  return { from: `${periodId}-01`, to: `${periodId}-${pad(lastDay(year, month))}` }
}

export function isCalendarMonth(from: string, to: string): boolean {
  if (!/^\d{4}-\d{2}-01$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return false
  if (from.slice(0, 7) !== to.slice(0, 7)) return false
  const [year, month] = from.split('-').map(Number)
  return to === `${from.slice(0, 7)}-${pad(lastDay(year, month))}`
}

// The calendar month before `from`/`to`, when that range is itself a
// calendar month. A custom range has no single previous month.
export function previousMonthRange(from: string, to: string): MonthRange | null {
  if (!isCalendarMonth(from, to)) return null
  const [year, month] = from.split('-').map(Number)
  return currentMonthRange(new Date(Date.UTC(year, month - 2, 1)))
}

// Defaults to today in Pacific time (as a UTC midnight, which the UTC
// getters below read back as that same date).
export function recentMonthIds(count: number, now = new Date(`${reportingToday()}T00:00:00Z`)): string[] {
  const ids: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    ids.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`)
  }
  return ids
}

export function previousPeriodId(periodId: string): string {
  const [year, month] = periodId.split('-').map(Number)
  const d = new Date(Date.UTC(year, month - 2, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}

// The firm is in California: months and quarters roll over at midnight
// Pacific (PST/PDT), on the server and in the browser alike.
export const REPORTING_TIME_ZONE = 'America/Los_Angeles'

// Today's date (YYYY-MM-DD) in `timeZone`, so periods roll over at the
// firm's local midnight rather than UTC's.
export function isoDateInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10)
}

export function daysBetweenInclusive(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
}

// A quarter in progress isn't compared until it has this many days of data:
// a handful of days gives near-zero counts (and data that hasn't finished
// arriving), which reads as a collapse. Until then the last complete
// quarter stays the focus.
export const COMPARISON_GRACE_DAYS = 15

// The first day a period starting on `from` is compared with the one before.
export function comparisonStartsOn(from: string): string {
  return addDays(from, COMPARISON_GRACE_DAYS - 1)
}

// Like-for-like comparison for a month: once it's over, the whole previous
// month; while it's running, the same number of elapsed days at the start
// of the previous month (clamped to that month's end).
export function comparableMonthRanges(
  periodId: string,
  today: string,
): { current: MonthRange; previous: MonthRange; elapsedDays: number | null } {
  const current = monthRangeFromId(periodId)
  const previous = monthRangeFromId(previousPeriodId(periodId))
  if (today > current.to || today < current.from) return { current, previous, elapsedDays: null }
  const elapsedDays = daysBetweenInclusive(current.from, today)
  const end = addDays(previous.from, elapsedDays - 1)
  return { current, previous: { from: previous.from, to: end > previous.to ? previous.to : end }, elapsedDays }
}

export function reportingToday(now = new Date()): string {
  return isoDateInZone(now, REPORTING_TIME_ZONE)
}

// The calendar month containing today, Pacific time.
export function reportingMonthRange(now = new Date()): MonthRange {
  return monthRangeFromId(reportingToday(now).slice(0, 7))
}

// What to compare a selected range with. A calendar month is compared
// like-for-like (see comparableMonthRanges); a custom range has no single
// previous period, so null.
export function comparablePreviousRange(from: string, to: string, today = reportingToday()): MonthRange | null {
  if (!isCalendarMonth(from, to)) return null
  return comparableMonthRanges(from.slice(0, 7), today).previous
}
