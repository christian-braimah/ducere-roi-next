import { bucketKey, bucketKeys, granularityFor, type Granularity } from '@/lib/monthRange'
import { coverageOf, type Coverage } from './coverage'

// Where a point's figures came from: the BigQuery export, monthly totals
// entered by hand (e.g. from a Google Ads report), part of a month the
// export only partly covers, or nothing at all.
export type SpendSource = 'export' | 'entered' | 'partial' | 'missing'

export type SpendPoint = {
  period: string
  cost: number | null
  clicks: number | null
  impressions: number | null
  source: SpendSource
}

export type SpendSeries = {
  granularity: Granularity
  points: SpendPoint[]
  /** Set when the range reaches before the export, so the series falls back to months. */
  monthlyFallbackBefore: string | null
}

/** Monthly totals entered by hand, keyed by 'YYYY-MM'. Clicks/impressions may be missing. */
export type EnteredMonth = { cost: number; clicks: number | null; impressions: number | null }

function lastDayOfMonth(monthId: string): string {
  const [year, month] = monthId.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

// Google Ads spend, clicks and impressions over a range for the Advertising
// page. Inside the export it's bucketed like the Website charts (day, week
// or month by the range's length). A range reaching before the export only
// has monthly figures for those earlier months, so the whole series
// switches to months, each taking the export where it covers the month,
// else the entered monthly totals, else the export's partial figures.
export function buildSpendSeries({
  range,
  today,
  daily,
  coverage,
  enteredByMonth,
}: {
  range: { from: string; to: string }
  today: string
  daily: Array<{ date: string; cost: number; clicks: number; impressions: number }>
  coverage: Coverage | null
  enteredByMonth: Map<string, EnteredMonth>
}): SpendSeries {
  const end = range.to < today ? range.to : today
  const beforeExport = !!coverage && range.from < coverage.from
  const granularity: Granularity = beforeExport ? 'month' : granularityFor(range.from, range.to)
  if (range.from > end) return { granularity, points: [], monthlyFallbackBefore: null }

  const exportByBucket = new Map<string, { cost: number; clicks: number; impressions: number }>()
  for (const day of daily) {
    if (day.date < range.from || day.date > end) continue
    const key = bucketKey(day.date, granularity, range.from)
    const bucket = exportByBucket.get(key) ?? { cost: 0, clicks: 0, impressions: 0 }
    bucket.cost += day.cost
    bucket.clicks += day.clicks
    bucket.impressions += day.impressions
    exportByBucket.set(key, bucket)
  }
  const fromExport = (period: string, source: SpendSource): SpendPoint => ({
    period,
    ...(exportByBucket.get(period) ?? { cost: 0, clicks: 0, impressions: 0 }),
    source,
  })

  const points = bucketKeys(range.from, end, granularity).map((period): SpendPoint => {
    if (!beforeExport) return fromExport(period, 'export')
    const monthFrom = `${period}-01` < range.from ? range.from : `${period}-01`
    const monthTo = lastDayOfMonth(period) > end ? end : lastDayOfMonth(period)
    const covered = coverageOf({ from: monthFrom, to: monthTo }, coverage)
    const entered = enteredByMonth.get(period)
    if (covered === 'all') return fromExport(period, 'export')
    if (entered) return { period, ...entered, source: 'entered' }
    if (covered === 'part') return fromExport(period, 'partial')
    return { period, cost: null, clicks: null, impressions: null, source: 'missing' }
  })

  return { granularity, points, monthlyFallbackBefore: beforeExport && coverage ? coverage.from : null }
}
