// ROI aggregation math shared by GET /projects/:id/roi, /dashboard/summary,
// and /dashboard/trends. Pure functions — no Firestore access here, callers
// pass in already-fetched cost/return records.
import { toDate } from './dates'

type AmountRecord = { amount?: unknown; occurredAt?: unknown }

function sumAmounts(records: AmountRecord[] = []): number {
  return records.reduce((sum, record) => sum + (Number(record.amount) || 0), 0)
}

// Guard against division by zero: with no cost basis, ROI is undefined
// rather than 0 or Infinity/NaN.
export function roiFromTotals(totalCost: number, totalReturn: number): number | null {
  if (!totalCost) return null
  return (totalReturn - totalCost) / totalCost
}

export function computeRoi(costs: AmountRecord[] = [], returns: AmountRecord[] = []) {
  const totalCost = sumAmounts(costs)
  const totalReturn = sumAmounts(returns)
  return { totalCost, totalReturn, roi: roiFromTotals(totalCost, totalReturn) }
}

export const VALID_INTERVALS = ['day', 'week', 'month'] as const
export type Interval = (typeof VALID_INTERVALS)[number]

// Returns a UTC-normalized bucket key for a given date + interval:
//   day   -> '2026-08-21'
//   week  -> '2026-08-16' (Sunday-starting week)
//   month -> '2026-08-01'
function bucketKey(date: Date, interval: Interval): string {
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth()
  const day = date.getUTCDate()

  if (interval === 'month') {
    return `${year}-${String(month + 1).padStart(2, '0')}-01`
  }

  if (interval === 'week') {
    const weekStart = new Date(Date.UTC(year, month, day))
    weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay())
    return weekStart.toISOString().slice(0, 10)
  }

  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
}

// Groups records by their occurredAt bucket and sums `amount` per bucket.
// Returns a plain object: { [period]: totalAmount }.
export function bucketByInterval(
  records: AmountRecord[] = [],
  interval: Interval = 'day',
): Record<string, number> {
  const normalizedInterval: Interval = VALID_INTERVALS.includes(interval) ? interval : 'day'
  const buckets: Record<string, number> = {}

  for (const record of records) {
    const date = toDate(record.occurredAt)
    if (!date) continue

    const key = bucketKey(date, normalizedInterval)
    buckets[key] = (buckets[key] || 0) + (Number(record.amount) || 0)
  }

  return buckets
}
