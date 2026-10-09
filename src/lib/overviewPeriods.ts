// The Overview's periods: a month ('2026-09'), a quarter ('2026-Q3'), a
// year ('2026', or 'last12' for the last 12 months) or all time ('all').
// They reach back to the first lead in HubSpot (September 2025). Advisor
// review began in September 2026, so before then only leads the Ducere
// Portal later matched count as qualified or clients.
import { addDays, comparisonStartsOn, daysBetweenInclusive, monthRangeFromId, previousPeriodId, reportingToday } from './monthRange'

export type PeriodKind = 'month' | 'quarter' | 'year' | 'all'
export type OverviewPeriod = { kind: PeriodKind; key: string }

/** The month of the first lead in HubSpot: the start of all time. */
export const HISTORY_START_MONTH = '2025-09'
export const HISTORY_START = `${HISTORY_START_MONTH}-01`

/** The first month with advisor-reviewed leads (the Leads page starts here). */
export const TRACKING_START_MONTH = '2026-09'
export const TRACKING_START = `${TRACKING_START_MONTH}-01`

/** The Year tab's rolling option. */
export const LAST_12_MONTHS = 'last12'

export const PERIOD_KINDS: { kind: PeriodKind; label: string }[] = [
  { kind: 'month', label: 'Month' },
  { kind: 'quarter', label: 'Quarter' },
  { kind: 'year', label: 'Year' },
  { kind: 'all', label: 'All time' },
]

export type PeriodRange = {
  key: string
  label: string
  /** Not before the first lead. */
  from: string
  /** Today while the period runs. */
  to: string
  /** The full period's last day. */
  end: string
  inProgress: boolean
}

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const quarterOf = (iso: string) => Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1
const max = (a: string, b: string) => (a > b ? a : b)

const monthIds = (from: string, to: string) => {
  const ids: string[] = []
  for (let id = from.slice(0, 7); id <= to.slice(0, 7); ) {
    ids.push(id)
    const [y, m] = id.split('-').map(Number)
    id = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  }
  return ids
}

/** The month `count` months before `monthId` ('2026-10', 11 → '2025-11'). */
function monthsBefore(monthId: string, count: number): string {
  let id = monthId
  for (let i = 0; i < count; i++) id = previousPeriodId(id)
  return id
}

function bounds(period: OverviewPeriod, today: string): { from: string; end: string; label: string } {
  if (period.kind === 'month') {
    const range = monthRangeFromId(period.key)
    return { from: range.from, end: range.to, label: monthLabel.format(new Date(`${period.key}-01T00:00:00Z`)) }
  }
  if (period.kind === 'quarter') {
    const year = Number(period.key.slice(0, 4))
    const quarter = Number(period.key.slice(-1))
    const first = `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}`
    const last = `${year}-${String(quarter * 3).padStart(2, '0')}`
    return { from: monthRangeFromId(first).from, end: monthRangeFromId(last).to, label: `Q${quarter} ${year}` }
  }
  if (period.kind === 'year' && period.key === LAST_12_MONTHS) {
    // This month and the 11 before it.
    return { from: `${monthsBefore(today.slice(0, 7), 11)}-01`, end: today, label: 'Last 12 months' }
  }
  if (period.kind === 'year') return { from: `${period.key}-01-01`, end: `${period.key}-12-31`, label: period.key }
  return { from: HISTORY_START, end: today, label: 'All time' }
}

export function periodRange(period: OverviewPeriod, today = reportingToday()): PeriodRange {
  const { from, end, label } = bounds(period, today)
  const rolling = period.kind === 'all' || period.key === LAST_12_MONTHS
  const inProgress = today >= from && today <= end && !rolling
  return { key: period.key, label, from: max(from, HISTORY_START), to: inProgress ? today : end, end, inProgress }
}

// The period before, as the comparison window: all of it, or its first days
// while `period` runs (like for like). Null for all time and the last 12
// months, and when the period before reaches back past the first lead.
export function comparisonRange(period: OverviewPeriod, today = reportingToday()): PeriodRange | null {
  let previous: OverviewPeriod
  if (period.kind === 'month') previous = { kind: 'month', key: previousPeriodId(period.key) }
  else if (period.kind === 'quarter') {
    const year = Number(period.key.slice(0, 4))
    const quarter = Number(period.key.slice(-1))
    previous = { kind: 'quarter', key: quarter === 1 ? `${year - 1}-Q4` : `${year}-Q${quarter - 1}` }
  } else if (period.kind === 'year' && period.key !== LAST_12_MONTHS) {
    previous = { kind: 'year', key: String(Number(period.key) - 1) }
  } else return null

  const current = periodRange(period, today)
  const full = periodRange(previous, today)
  // A period only partly in the history isn't a fair baseline.
  if (bounds(previous, today).from < HISTORY_START) return null
  if (!current.inProgress) return full
  // The same elapsed days at the start of the previous period.
  const days = daysBetweenInclusive(bounds(period, today).from, current.to)
  const end = addDays(bounds(previous, today).from, days - 1)
  return { ...full, to: end > full.end ? full.end : end }
}

/** Whether every day of a range had advisor review, so qualified and clients are complete. */
export function wasReviewed(range: { from: string }): boolean {
  return range.from >= TRACKING_START
}

/** The months a range touches, as 'YYYY-MM'. */
export function monthsInRange(range: { from: string; to: string }): string[] {
  return monthIds(range.from, range.to)
}

// The months a period's chart shows: a quarter's 12 months up to its end
// (for context, with its own months highlighted); otherwise the period's
// months. Never before the first lead or after today.
export function chartMonths(period: OverviewPeriod, today = reportingToday()): string[] {
  if (period.kind === 'month') return []
  const range = periodRange(period, today)
  const lastMonth = range.to.slice(0, 7)
  const first = period.kind === 'quarter' ? monthsBefore(range.end.slice(0, 7), 11) : range.from.slice(0, 7)
  return monthIds(max(`${first}-01`, HISTORY_START), `${lastMonth}-01`)
}

// The periods of a kind a viewer can pick, newest first.
export function periodOptions(kind: PeriodKind, today = reportingToday()): { key: string; label: string }[] {
  const months = monthIds(HISTORY_START, today)
  let keys: string[]
  if (kind === 'month') keys = months
  else if (kind === 'quarter') keys = [...new Set(months.map((id) => `${id.slice(0, 4)}-Q${quarterOf(`${id}-01`)}`))]
  else if (kind === 'year') keys = [...new Set(months.map((id) => id.slice(0, 4)))]
  else keys = ['all']
  const options = keys.reverse().map((key) => ({ key, label: periodRange({ kind, key }, today).label }))
  return kind === 'year' ? [{ key: LAST_12_MONTHS, label: 'Last 12 months' }, ...options] : options
}

// The period shown when a kind is first picked. A month or quarter less
// than 15 days old is too new to compare, so the last complete one is shown
// until then (the same rule as the AI overview). A year is the last 12 months.
export function defaultPeriod(kind: PeriodKind, today = reportingToday()): OverviewPeriod {
  if (kind === 'year') return { kind, key: LAST_12_MONTHS }
  if (kind === 'all') return { kind, key: 'all' }
  const options = periodOptions(kind, today)
  const current = options[0]
  const tooEarly = current && today < comparisonStartsOn(periodRange({ kind, key: current.key }, today).from)
  const pick = tooEarly && options[1] ? options[1] : current
  return { kind, key: pick?.key ?? (kind === 'month' ? today.slice(0, 7) : `${today.slice(0, 4)}-Q${quarterOf(today)}`) }
}

export function isValidPeriod(period: OverviewPeriod, today = reportingToday()): boolean {
  return periodOptions(period.kind, today).some((option) => option.key === period.key)
}
