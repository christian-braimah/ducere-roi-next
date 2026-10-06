// Sums a LinkedIn Page Analytics export's daily rows over a date range, for
// the quarter comparison. No imports, so the tests can load it directly.
//
// An export only covers the window it was downloaded for, so a range the
// export doesn't reach is "not imported" rather than zero, and a range it
// only partly covers is flagged instead of shown as complete.

export type DailyRow = { date: string; [key: string]: unknown }

export function sumDailyInRange(
  rows: DailyRow[] | undefined,
  key: string,
  range: { from: string; to: string },
): { value: number | null; note?: string } {
  const dated = (rows ?? []).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date))
  if (dated.length === 0) return { value: null, note: 'Not imported' }

  const dates = dated.map((row) => row.date).sort()
  const first = dates[0]
  const last = dates[dates.length - 1]
  if (range.to < first || range.from > last) return { value: null, note: 'Outside the imported export' }

  const value = dated
    .filter((row) => row.date >= range.from && row.date <= range.to)
    .reduce((sum, row) => sum + (Number(row[key]) || 0), 0)
  const partial = range.from < first || range.to > last
  return partial ? { value, note: `Export covers ${first} to ${last}` } : { value }
}

export type PostRow = { createdDate?: unknown; impressions?: unknown; [key: string]: unknown }

type Figure = { value: number | null; note?: string }

// Posts published in a range, their average impressions (each post's own
// lifetime impressions, as of the export) and engagement rate (likes,
// comments and reposts per impression, as a percentage). Coverage follows
// the content export's daily rows, like sumDailyInRange. A range reaching
// the export's last day holds recent posts still collecting impressions,
// so its per-post figures are flagged as provisional rather than a drop.
export function postStatsInRange(
  posts: PostRow[] | undefined,
  contentDaily: DailyRow[] | undefined,
  range: { from: string; to: string },
): { posts: Figure; impressionsPerPost: Figure; engagementRate: Figure } {
  const coverage = sumDailyInRange(contentDaily, 'impressionsTotal', range)
  if (coverage.value == null || !posts) {
    const missing = { value: null, note: coverage.note ?? 'Not imported' }
    return { posts: missing, impressionsPerPost: missing, engagementRate: missing }
  }
  const inRange = posts.filter((post) => {
    const date = typeof post.createdDate === 'string' ? post.createdDate : ''
    return date >= range.from && date <= range.to
  })
  const dates = (contentDaily ?? []).map((row) => row.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
  const last = dates[dates.length - 1]
  const partial = coverage.note ? { note: coverage.note } : {}
  const provisional = coverage.note ? partial : range.to >= last ? { note: 'Recent posts are still collecting impressions' } : {}
  const impressions = inRange.reduce((sum, post) => sum + (Number(post.impressions) || 0), 0)
  const interactions = inRange.reduce(
    (sum, post) => sum + (Number(post.likes) || 0) + (Number(post.comments) || 0) + (Number(post.reposts) || 0),
    0,
  )
  return {
    posts: { value: inRange.length, ...partial },
    impressionsPerPost: inRange.length === 0 ? { value: null, note: 'No posts' } : { value: impressions / inRange.length, ...provisional },
    engagementRate: impressions === 0 ? { value: null, note: 'No impressions' } : { value: (interactions / impressions) * 100, ...provisional },
  }
}
