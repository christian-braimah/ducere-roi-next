import type { MetricChange, MetricPolarity, MetricUnit } from '@/lib/aiOverview/types'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usdCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const ratio = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

function formatValue(value: number, unit: MetricUnit): string {
  if (unit === 'usdCents') return usdCents.format(value)
  if (unit === 'ratio') return ratio.format(value)
  return unit === 'usd' ? usd.format(value) : count.format(value)
}

// Decimal places a unit's change is judged at, so a cost per click moving
// from $2.13 to $2.40 isn't rounded into "no change".
const PRECISION: Record<Exclude<MetricUnit, 'percent'>, number> = { count: 0, usd: 0, usdCents: 2, ratio: 1 }

// Rates (unit 'percent', given as percentages, e.g. 6.6 for 6.6%) change in
// percentage points: "+0.4 pts", not a percentage of a percentage.
function compareRate(current: number, baseline: number, polarity: MetricPolarity): MetricChange {
  const abs = Math.round((current - baseline) * 10) / 10
  const pct = baseline === 0 ? null : Math.round(((current - baseline) / Math.abs(baseline)) * 100)
  const direction = abs === 0 ? 'flat' : abs > 0 ? 'up' : 'down'
  const good = polarity === 'neutral' || direction === 'flat' ? null : (direction === 'up') === (polarity === 'upIsGood')
  const sign = abs > 0 ? '+' : abs < 0 ? '−' : ''
  return { abs, pct, direction, good, display: `${sign}${Math.abs(abs).toFixed(1)} pts` }
}

// Change of `current` against `baseline`. Null when either side is missing,
// so a badge is never shown for a figure we could not read. Spend stays
// uncoloured; a falling cost is good news.
export function compareMetric(
  current: number | null,
  baseline: number | null,
  unit: MetricUnit,
  polarity: MetricPolarity,
): MetricChange | null {
  if (current == null || baseline == null) return null
  if (unit === 'percent') return compareRate(current, baseline, polarity)
  const factor = 10 ** PRECISION[unit]
  const abs = Math.round(current * factor) / factor - Math.round(baseline * factor) / factor
  const pct = baseline === 0 ? null : ((current - baseline) / Math.abs(baseline)) * 100
  const roundedPct = pct == null ? null : Math.abs(pct) < 1 && pct !== 0 ? Math.round(pct * 10) / 10 : Math.round(pct)
  const direction = abs === 0 ? 'flat' : abs > 0 ? 'up' : 'down'
  const good = polarity === 'neutral' || direction === 'flat' ? null : (direction === 'up') === (polarity === 'upIsGood')
  const sign = abs > 0 ? '+' : abs < 0 ? '−' : ''
  const display =
    roundedPct != null ? `${sign}${Math.abs(roundedPct)}%` : `${sign}${formatValue(Math.abs(abs), unit)}`
  return { abs, pct: roundedPct, direction, good, display }
}
