import { format, parseISO } from 'date-fns'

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

export function quarterRangeOf(year: number, quarter: number): MonthRange {
  const startMonth = (quarter - 1) * 3 + 1
  return { from: `${year}-${pad(startMonth)}-01`, to: `${year}-${pad(startMonth + 2)}-${pad(lastDay(year, startMonth + 2))}` }
}

// The calendar quarter `from`/`to` covers exactly, if it does.
export function calendarQuarterOf(from: string, to: string): { year: number; quarter: number } | null {
  const year = Number(from.slice(0, 4))
  const month = Number(from.slice(5, 7))
  if ((month - 1) % 3 !== 0) return null
  const quarter = (month - 1) / 3 + 1
  const range = quarterRangeOf(year, quarter)
  return range.from === from && range.to === to ? { year, quarter } : null
}

// Like-for-like comparison for a quarter, the same rule as for a month:
// the whole previous quarter once it's over, otherwise its same number of
// elapsed days.
function comparableQuarterPrevious(year: number, quarter: number, today: string): MonthRange {
  const current = quarterRangeOf(year, quarter)
  const previous = quarter === 1 ? quarterRangeOf(year - 1, 4) : quarterRangeOf(year, quarter - 1)
  if (today > current.to || today < current.from) return previous
  const end = addDays(previous.from, daysBetweenInclusive(current.from, today) - 1)
  return { from: previous.from, to: end > previous.to ? previous.to : end }
}

// What to compare a selected range with. A calendar month or quarter is
// compared like-for-like; any other range has no single previous period,
// so null.
export function comparablePreviousRange(from: string, to: string, today = reportingToday()): MonthRange | null {
  if (isCalendarMonth(from, to)) return comparableMonthRanges(from.slice(0, 7), today).previous
  const quarter = calendarQuarterOf(from, to)
  return quarter ? comparableQuarterPrevious(quarter.year, quarter.quarter, today) : null
}

// The two complete quarters before the one containing `today`, e.g. Q2–Q3
// during Q4. The pages' default period.
export function lastTwoQuartersRange(today = reportingToday()): MonthRange {
  const year = Number(today.slice(0, 4))
  const currentQuarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1
  // Quarters counted from year 0, so stepping back crosses years cleanly.
  const twoBack = year * 4 + (currentQuarter - 1) - 2
  const lastOne = twoBack + 1
  return {
    from: quarterRangeOf(Math.floor(twoBack / 4), (twoBack % 4) + 1).from,
    to: quarterRangeOf(Math.floor(lastOne / 4), (lastOne % 4) + 1).to,
  }
}

export type PeriodPreset = { id: string; label: string; range: MonthRange }

// The quick periods offered next to the date picker: this month, last
// month, this year's quarters so far (plus last year's Q4 while Q1 is the
// only one), the last two complete quarters, and year to date. Ranges run to the period's last day, like
// the month ranges the pages already use.
export function periodPresets(today = reportingToday()): PeriodPreset[] {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const currentQuarter = Math.floor((month - 1) / 3) + 1
  const thisMonth = monthRangeFromId(today.slice(0, 7))
  const lastMonth = monthRangeFromId(previousPeriodId(today.slice(0, 7)))

  const quarters: PeriodPreset[] = []
  if (currentQuarter === 1) {
    quarters.push({ id: `${year - 1}-Q4`, label: `Q4 ${year - 1}`, range: quarterRangeOf(year - 1, 4) })
  }
  for (let q = 1; q <= currentQuarter; q++) {
    quarters.push({
      id: `${year}-Q${q}`,
      label: q === currentQuarter ? `Q${q} ${year} (so far)` : `Q${q} ${year}`,
      range: quarterRangeOf(year, q),
    })
  }

  return [
    { id: 'this-month', label: 'This month', range: thisMonth },
    { id: 'last-month', label: 'Last month', range: lastMonth },
    ...quarters,
    { id: 'last-2-quarters', label: 'Last 2 quarters', range: lastTwoQuartersRange(today) },
    { id: 'ytd', label: 'Year to date', range: { from: `${year}-01-01`, to: today } },
  ]
}

// The preset a range is exactly, or null for a custom range.
export function matchPeriodPreset(from: string, to: string, today = reportingToday()): PeriodPreset | null {
  return periodPresets(today).find((p) => p.range.from === from && p.range.to === to) ?? null
}

// A `from`/`to` pair read from the URL, or null when either is missing or
// not a real ISO date, or the range runs backwards.
export function parseRangeParams(from: string | null, to: string | null): MonthRange | null {
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || from > to) return null
  return { from, to }
}

// The range a page shows for the URL's `from`/`to`: those dates when they're
// valid, else the default, the last two complete quarters. The pages
// (hooks/useUrlDateRange.ts) and the sidebar's prefetch use it, so a
// prefetched range is the one the page then asks for.
export function urlRangeOrDefault(from: string | null, to: string | null, today = reportingToday()): MonthRange {
  return parseRangeParams(from, to) ?? lastTwoQuartersRange(today)
}

// The earlier period's figures to set beside `current`, or null: only the
// period comparablePreviousRange picks for `current`'s own range counts. So
// while a page still shows the last range's figures (dimmed) or the earlier
// period is still on its way, badges never compare figures of two
// unrelated periods, and a range the server changed gets no badges.
export function comparableFigures<T extends { range: MonthRange }>(
  current: T | null | undefined,
  previous: T | null | undefined,
  today = reportingToday(),
): T | null {
  if (!current || !previous) return null
  const expected = comparablePreviousRange(current.range.from, current.range.to, today)
  return expected && previous.range.from === expected.from && previous.range.to === expected.to ? previous : null
}

// Same display format as formatDate() in formatDate.ts ("Apr-01-2026"),
// repeated here so this file stays free of local imports (the tests load
// it directly with Node).
function displayDate(iso: string): string {
  return format(parseISO(iso), 'MMM dd yyyy')
}

// A short note for when change badges are missing, so their absence isn't
// a mystery. Null when they show: each badge already says what it's
// compared with ("vs Q2 2026"). `hasComparison` is false when the earlier
// period couldn't be loaded.
export function comparisonNote(
  range: { from: string; to: string },
  hasComparison: boolean,
  today = reportingToday(),
): string | null {
  if (!comparablePreviousRange(range.from, range.to, today)) return 'No change figures for this range.'
  return hasComparison ? null : 'Previous period unavailable.'
}

// The short form for beside a change badge: "vs Q2 2026", "vs Aug 2026", or
// "vs Sep-01 – Sep-05" for a period still running. Null when the range has
// no single previous period.
export function comparisonLabel(range: { from: string; to: string }, today = reportingToday()): string | null {
  const previous = comparablePreviousRange(range.from, range.to, today)
  if (!previous) return null
  if (today >= range.from && today <= range.to) {
    return `vs ${format(parseISO(previous.from), 'MMM dd')} – ${format(parseISO(previous.to), 'MMM dd')}`
  }
  if (isCalendarMonth(range.from, range.to)) return `vs ${format(parseISO(previous.from), 'MMM yyyy')}`
  const quarter = calendarQuarterOf(previous.from, previous.to)
  return quarter ? `vs Q${quarter.quarter} ${quarter.year}` : null
}

// How finely a chart over `from`–`to` is bucketed: daily for up to about
// two months, weekly for up to about six, monthly beyond that. Keeps every
// period readable as roughly 5–60 points.
export type Granularity = 'day' | 'week' | 'month'

export function granularityFor(from: string, to: string): Granularity {
  const days = daysBetweenInclusive(from, to)
  if (days <= 62) return 'day'
  if (days <= 184) return 'week'
  return 'month'
}

// Monday of the ISO week `date` falls in.
function isoMonday(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7))
}

// Monday of ISO week `week` of `isoYear` (week 1 holds the year's first Thursday).
export function isoWeekStart(isoYear: number, week: number): string {
  const jan4 = `${isoYear}-01-04`
  return addDays(isoMonday(jan4), (week - 1) * 7)
}

// The bucket a day belongs to: the day itself, its week's Monday (or the
// range start, for a week the range only partly covers), or 'YYYY-MM'.
export function bucketKey(date: string, granularity: Granularity, rangeFrom: string): string {
  if (granularity === 'day') return date
  if (granularity === 'month') return date.slice(0, 7)
  const monday = isoMonday(date)
  return monday < rangeFrom ? rangeFrom : monday
}

// Every bucket from `from` to `to`, in order, so quiet days/weeks/months
// still get a point rather than a gap.
export function bucketKeys(from: string, to: string, granularity: Granularity): string[] {
  const keys: string[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const key = bucketKey(date, granularity, from)
    if (keys[keys.length - 1] !== key) keys.push(key)
  }
  return keys
}

// Axis label and full (tooltip/table) label for a bucket.
export function bucketLabel(key: string, granularity: Granularity, full = false): string {
  if (granularity === 'month') {
    const date = parseISO(`${key}-01`)
    return format(date, full ? 'MMM yyyy' : 'MMM')
  }
  const date = parseISO(key)
  if (!full) return format(date, 'MMM dd')
  return granularity === 'week' ? `Week of ${format(date, 'MMM dd yyyy')}` : format(date, 'MMM dd yyyy')
}

// "Oct-01-2026 to Oct-05-2026 (so far)": a range as far as there's data,
// marking one still running.
export function rangeSoFar(range: { from: string; to: string }, today = reportingToday()): string {
  if (today < range.from || today >= range.to) return `${displayDate(range.from)} to ${displayDate(range.to)}`
  return `${displayDate(range.from)} to ${displayDate(today)} (so far)`
}
