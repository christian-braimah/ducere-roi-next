// Display-only guard for rate charts: a rate worked out from a handful of
// deliveries (a 2-person test send) is mostly noise, and one such bucket
// can spike a trend line to 100%. Buckets below the threshold keep their
// counts but have their rates left off the chart. Totals and KPI figures
// are untouched; they're already weighted by deliveries.
export const MIN_RATE_DELIVERIES = 20

export function guardLowVolumeRates<T extends Record<string, number | string | null>>(
  points: T[],
  rateKeys: string[],
  volumeKey = 'delivered',
  min = MIN_RATE_DELIVERIES,
): { points: T[]; excluded: number } {
  let excluded = 0
  const guarded = points.map((point) => {
    const volume = Number(point[volumeKey]) || 0
    const hasRate = rateKeys.some((key) => point[key] != null)
    if (volume >= min || !hasRate) return point
    excluded += 1
    const next: Record<string, number | string | null> = { ...point }
    for (const key of rateKeys) next[key] = null
    return next as T
  })
  return { points: guarded, excluded }
}
