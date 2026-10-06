// Calendar-quarter date math (Q1 = Jan–Mar), as ISO dates to match
// periods.service.ts's `YYYY-MM` period ids and every integration's
// `from`/`to` params. "Today" is the firm's local date (Pacific time) —
// in UTC the new quarter would start at 4–5pm on the last day of the old one.
import type { QuarterInfo, QuarterKey, QuarterStatus } from '@/lib/aiOverview/types'
import { comparisonStartsOn, daysBetweenInclusive, monthRangeFromId, previousPeriodId, reportingToday } from '@/lib/monthRange'

export type DateRange = { from: string; to: string }

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function utc(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day))
}

export function todayIso(): string {
  return reportingToday()
}

export function quarterKey(year: number, quarter: number): QuarterKey {
  return `${year}-Q${quarter}` as QuarterKey
}

export function quarterRange(year: number, quarter: number): DateRange {
  const startMonth = (quarter - 1) * 3
  return { from: iso(utc(year, startMonth, 1)), to: iso(utc(year, startMonth + 3, 0)) }
}

export function previousQuarter(year: number, quarter: number): { year: number; quarter: number } {
  return quarter === 1 ? { year: year - 1, quarter: 4 } : { year, quarter: quarter - 1 }
}

export function quarterInfo(year: number, quarter: number, today = todayIso()): QuarterInfo {
  const range = quarterRange(year, quarter)
  const status: QuarterStatus = today > range.to ? 'complete' : today < range.from ? 'notStarted' : 'inProgress'
  return {
    key: quarterKey(year, quarter),
    label: `Q${quarter} ${year}`,
    // An in-progress quarter's data only runs to today.
    from: range.from,
    to: status === 'inProgress' ? today : range.to,
    status,
  }
}

// The like-for-like baseline for a quarter still in progress: the same
// number of elapsed days at the start of the previous quarter (clamped to
// that quarter's end, since quarters differ by a day or two in length).
export function sameElapsedWindow(current: QuarterInfo, previous: DateRange): DateRange & { days: number } {
  const days = daysBetweenInclusive(current.from, current.to)
  const end = new Date(Date.parse(previous.from) + (days - 1) * 86_400_000)
  const to = iso(end) > previous.to ? previous.to : iso(end)
  return { from: previous.from, to, days }
}

// The quarter `today` falls in, while it's still too early to compare it
// (see COMPARISON_GRACE_DAYS). Null once its comparison has started.
export function pendingQuarter(today = todayIso()): { year: number; quarter: number; label: string; startsOn: string } | null {
  const year = Number(today.slice(0, 4))
  const quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1
  const startsOn = comparisonStartsOn(quarterRange(year, quarter).from)
  return today < startsOn ? { year, quarter, label: `Q${quarter} ${year}`, startsOn } : null
}

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// A calendar month ('2026-09') in the same shape as a quarter, for the
// monthly overview.
export function monthInfo(monthId: string, today = todayIso()): QuarterInfo {
  const range = monthRangeFromId(monthId)
  const status: QuarterStatus = today > range.to ? 'complete' : today < range.from ? 'notStarted' : 'inProgress'
  return {
    key: monthId,
    label: monthName.format(new Date(`${monthId}-01T00:00:00Z`)),
    from: range.from,
    to: status === 'inProgress' ? today : range.to,
    status,
  }
}

// The month the monthly overview describes: the current month once it has
// enough days to compare (see COMPARISON_GRACE_DAYS), otherwise the last
// complete one, with the current month as `pending`.
export function monthFocus(today = todayIso()): {
  focus: QuarterInfo
  previous: QuarterInfo
  pending: { label: string; startsOn: string } | null
} {
  const current = monthInfo(today.slice(0, 7), today)
  const startsOn = comparisonStartsOn(current.from)
  const tooEarly = today < startsOn
  const focus = tooEarly ? monthInfo(previousPeriodId(current.key), today) : current
  return {
    focus,
    previous: monthInfo(previousPeriodId(focus.key), today),
    pending: tooEarly ? { label: current.label, startsOn } : null,
  }
}

// `YYYY-MM` ids of every calendar month a range touches.
export function monthIdsInRange(range: DateRange): string[] {
  const [fromYear, fromMonth] = range.from.split('-').map(Number)
  const [toYear, toMonth] = range.to.split('-').map(Number)
  const ids: string[] = []
  let year = fromYear
  let month = fromMonth
  while (year < toYear || (year === toYear && month <= toMonth)) {
    ids.push(`${year}-${String(month).padStart(2, '0')}`)
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return ids
}

// Splits a range at month boundaries — used to keep each HubSpot search
// under its 100-result page limit (see hubspot.service.ts's `truncated`).
export function splitRangeByMonth(range: DateRange): DateRange[] {
  return monthIdsInRange(range).map((monthId) => {
    const [y, m] = monthId.split('-').map(Number)
    const monthStart = iso(utc(y, m - 1, 1))
    const monthEnd = iso(utc(y, m, 0))
    return {
      from: monthStart < range.from ? range.from : monthStart,
      to: monthEnd > range.to ? range.to : monthEnd,
    }
  })
}
