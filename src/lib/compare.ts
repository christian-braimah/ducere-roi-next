import type { MetricChange, MetricPolarity, MetricUnit } from '@/lib/aiOverview/types'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

function formatValue(value: number, unit: MetricUnit): string {
  return unit === 'usd' ? usd.format(value) : count.format(value)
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
  const abs = Math.round(current) - Math.round(baseline)
  const pct = baseline === 0 ? null : ((current - baseline) / Math.abs(baseline)) * 100
  const roundedPct = pct == null ? null : Math.abs(pct) < 1 && pct !== 0 ? Math.round(pct * 10) / 10 : Math.round(pct)
  const direction = abs === 0 ? 'flat' : abs > 0 ? 'up' : 'down'
  const good = polarity === 'neutral' || direction === 'flat' ? null : (direction === 'up') === (polarity === 'upIsGood')
  const sign = abs > 0 ? '+' : abs < 0 ? '−' : ''
  const display =
    roundedPct != null ? `${sign}${Math.abs(roundedPct)}%` : `${sign}${formatValue(Math.abs(abs), unit)}`
  return { abs, pct: roundedPct, direction, good, display }
}
