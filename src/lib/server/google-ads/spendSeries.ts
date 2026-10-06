import { bucketKey, bucketKeys, granularityFor, type Granularity } from '@/lib/monthRange'
import { coverageOf, type Coverage } from './coverage'

// Where a spend point's figure came from: the BigQuery export, a monthly
// total entered by hand (e.g. from a Google Ads report), part of a month the
// export only partly covers, or nothing at all.
export type SpendSource = 'export' | 'entered' | 'partial' | 'missing'

export type SpendSeries = {
  granularity: Granularity
  points: Array<{ period: string; cost: number | null; source: SpendSource }>
  /** Set when the range reaches before the export, so the series falls back to months. */
  monthlyFallbackBefore: string | null
}

function lastDayOfMonth(monthId: string): string {
  const [year, month] = monthId.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

// Google Ads spend over a range for the Advertising chart. Inside the
// export it's bucketed like the Website charts (day, week or month by the
// range's length). A range reaching before the export only has monthly
// figures for those earlier months, so the whole series switches to months,
// each taking the export where it covers the month, else the entered
// monthly total, else the export's partial figure.
export function buildSpendSeries({
  range,
  today,
  daily,
  coverage,
  enteredByMonth,
}: {
  range: { from: string; to: string }
  today: string
  daily: Array<{ date: string; cost: number }>
  coverage: Coverage | null
  enteredByMonth: Map<string, number>
}): SpendSeries {
  const end = range.to < today ? range.to : today
  const beforeExport = !!coverage && range.from < coverage.from
  const granularity: Granularity = beforeExport ? 'month' : granularityFor(range.from, range.to)
  if (range.from > end) return { granularity, points: [], monthlyFallbackBefore: null }

  const exportByBucket = new Map<string, number>()
  for (const day of daily) {
    if (day.date < range.from || day.date > end) continue
    const key = bucketKey(day.date, granularity, range.from)
    exportByBucket.set(key, (exportByBucket.get(key) ?? 0) + day.cost)
  }

  const points = bucketKeys(range.from, end, granularity).map((period) => {
    if (!beforeExport) return { period, cost: exportByBucket.get(period) ?? 0, source: 'export' as const }
    const monthFrom = `${period}-01` < range.from ? range.from : `${period}-01`
    const monthTo = lastDayOfMonth(period) > end ? end : lastDayOfMonth(period)
    const covered = coverageOf({ from: monthFrom, to: monthTo }, coverage)
    const entered = enteredByMonth.get(period)
    if (covered === 'all') return { period, cost: exportByBucket.get(period) ?? 0, source: 'export' as const }
    if (entered != null) return { period, cost: entered, source: 'entered' as const }
    if (covered === 'part') return { period, cost: exportByBucket.get(period) ?? 0, source: 'partial' as const }
    return { period, cost: null, source: 'missing' as const }
  })

  return { granularity, points, monthlyFallbackBefore: beforeExport && coverage ? coverage.from : null }
}
