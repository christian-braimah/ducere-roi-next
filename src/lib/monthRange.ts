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

export function recentMonthIds(count: number, now = new Date()): string[] {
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
