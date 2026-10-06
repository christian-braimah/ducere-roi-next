// Period figures, comparisons and trend points for the Social page, worked
// out from uploaded LinkedIn Page Analytics exports. An export only runs to
// the day it was downloaded, so "today" for comparisons is the export's
// last day: October so far is compared with the same days of September
// that the export actually has for October, never with days it lacks.
import { formatDate } from './formatDate'
import {
  bucketKey,
  bucketKeys,
  comparablePreviousRange,
  comparisonLabel,
  granularityFor,
  type Granularity,
  type MonthRange,
} from './monthRange'

type DailyRow = { date: string; [key: string]: unknown }

function datedRows(rows: DailyRow[] | undefined): DailyRow[] {
  return (rows ?? []).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date))
}

/** First and last day an export covers. */
export function exportSpan(rows: DailyRow[] | undefined): MonthRange | null {
  const dates = datedRows(rows).map((row) => row.date).sort()
  return dates.length > 0 ? { from: dates[0], to: dates[dates.length - 1] } : null
}

function sum(rows: DailyRow[], key: string, from: string, to: string): number {
  return rows.filter((row) => row.date >= from && row.date <= to).reduce((total, row) => total + (Number(row[key]) || 0), 0)
}

export type PeriodFigure = {
  value: number | null
  previous: number | null
  /** "vs Q2 2026", when there's a comparison. */
  comparedWith: string | null
  /** Why the figure is missing or incomplete, e.g. "To Sep-30-2026 (last import)". */
  note: string | null
}

// The day comparisons run to: today, or the export's last day if earlier.
function asOfDay(span: MonthRange, today: string): string {
  return span.to < today ? span.to : today
}

// A summed daily figure (followers gained, page views, impressions) for the
// range, with a like-for-like previous figure when the export covers it.
export function dailyFigure(rows: DailyRow[] | undefined, key: string, range: MonthRange, today: string): PeriodFigure {
  const dated = datedRows(rows)
  const span = exportSpan(dated)
  if (!span) return { value: null, previous: null, comparedWith: null, note: 'Not imported' }
  if (range.from > span.to) {
    return { value: null, previous: null, comparedWith: null, note: `No data after ${formatDate(span.to)} (last import)` }
  }
  const asOf = asOfDay(span, today)
  const end = range.to < asOf ? range.to : asOf
  const value = sum(dated, key, range.from, end)
  const previousRange = comparablePreviousRange(range.from, range.to, asOf)
  const previous = previousRange && previousRange.from >= span.from ? sum(dated, key, previousRange.from, previousRange.to) : null
  const runsPastExport = (range.to < today ? range.to : today) > span.to
  return {
    value,
    previous,
    comparedWith: previous != null ? comparisonLabel(range, asOf) : null,
    note: runsPastExport ? `To ${formatDate(span.to)} (last import)` : null,
  }
}

type Post = Record<string, unknown>

function postsBetween(posts: Post[], from: string, to: string): Post[] {
  return posts.filter((post) => {
    const date = typeof post.createdDate === 'string' ? post.createdDate : ''
    return date >= from && date <= to
  })
}

function engagementRate(posts: Post[]): number | null {
  const impressions = posts.reduce((total, post) => total + (Number(post.impressions) || 0), 0)
  if (impressions === 0) return null
  const interactions = posts.reduce(
    (total, post) => total + (Number(post.likes) || 0) + (Number(post.comments) || 0) + (Number(post.reposts) || 0),
    0,
  )
  return interactions / impressions
}

// Posts published, and engagement (likes, comments and reposts per
// impression) on those posts, for the range and its comparable previous
// window. `contentDaily` gives the export's span.
export function postFigures(
  posts: Post[] | undefined,
  contentDaily: DailyRow[] | undefined,
  range: MonthRange,
  today: string,
): { published: PeriodFigure; engagement: PeriodFigure } {
  const span = exportSpan(contentDaily)
  const none = { value: null, previous: null, comparedWith: null, note: 'Not imported' }
  if (!span || !posts) return { published: none, engagement: none }
  if (range.from > span.to) {
    const note = `No data after ${formatDate(span.to)} (last import)`
    return { published: { ...none, note }, engagement: { ...none, note } }
  }
  const asOf = asOfDay(span, today)
  const end = range.to < asOf ? range.to : asOf
  const current = postsBetween(posts, range.from, end)
  const previousRange = comparablePreviousRange(range.from, range.to, asOf)
  const previousPosts = previousRange && previousRange.from >= span.from ? postsBetween(posts, previousRange.from, previousRange.to) : null
  const comparedWith = previousPosts ? comparisonLabel(range, asOf) : null
  const note = (range.to < today ? range.to : today) > span.to ? `To ${formatDate(span.to)} (last import)` : null
  return {
    published: { value: current.length, previous: previousPosts ? previousPosts.length : null, comparedWith, note },
    engagement: {
      value: engagementRate(current),
      previous: previousPosts ? engagementRate(previousPosts) : null,
      comparedWith,
      note,
    },
  }
}

export type LinkedInTrendMetric = { key: string; label: string; rows: DailyRow[] | undefined; field: string }

// One point per day, week or month (by the range's length) for each metric,
// up to the last day any export covers. Days with no row count as zero.
export function linkedinTrend(
  metrics: LinkedInTrendMetric[],
  range: MonthRange,
  today: string,
): { granularity: Granularity; points: Array<Record<string, number | string>> } {
  const granularity = granularityFor(range.from, range.to)
  const lastDays = metrics.map((m) => exportSpan(m.rows)?.to).filter((d): d is string => !!d).sort()
  const lastDay = lastDays[lastDays.length - 1]
  if (!lastDay) return { granularity, points: [] }
  const end = [range.to, today, lastDay].sort()[0]
  if (range.from > end) return { granularity, points: [] }

  const points = bucketKeys(range.from, end, granularity).map((period) => {
    const point: Record<string, number | string> = { period }
    for (const metric of metrics) point[metric.key] = 0
    return point
  })
  const byPeriod = new Map(points.map((point) => [point.period as string, point]))
  for (const metric of metrics) {
    for (const row of datedRows(metric.rows)) {
      if (row.date < range.from || row.date > end) continue
      const point = byPeriod.get(bucketKey(row.date, granularity, range.from))
      if (point) point[metric.key] = (Number(point[metric.key]) || 0) + (Number(row[metric.field]) || 0)
    }
  }
  return { granularity, points }
}
