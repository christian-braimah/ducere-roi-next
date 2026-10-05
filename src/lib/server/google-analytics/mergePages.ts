// Combines GA4 page rows that are the same page reached on a different
// host: www.ducerewealth.com/about and ducerewealth.com/about are one page
// to a reader, but GA4 reports them separately (and separately again if the
// page's <title> changed during the period).

export type PageRow = {
  pageTitle: string
  hostName: string
  /** Path plus query string, e.g. "/about" or "/contact?utm_source=x". */
  path: string
  views: number
  activeUsers: number
  events: number
  bounceRate: number
}

function pageKey(row: PageRow): string {
  return `${row.hostName.toLowerCase().replace(/^www\./, '')}${row.path}`
}

// Views and events add up exactly. Active users are summed too, which can
// count someone twice if they visited both hosts in the period — rare, and
// GA4 can't de-duplicate users across rows after the fact. Bounce rate is
// weighted by views. The title and host shown are those of the busiest row.
export function mergePagesByHost(rows: PageRow[]): PageRow[] {
  const merged = new Map<string, { row: PageRow; topViews: number }>()
  for (const row of rows) {
    const key = pageKey(row)
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, { row: { ...row }, topViews: row.views })
      continue
    }
    const target = existing.row
    const views = target.views + row.views
    target.bounceRate = views > 0 ? (target.bounceRate * target.views + row.bounceRate * row.views) / views : 0
    target.views = views
    target.activeUsers += row.activeUsers
    target.events += row.events
    if (row.views > existing.topViews) {
      existing.topViews = row.views
      target.pageTitle = row.pageTitle
      target.hostName = row.hostName
    }
  }
  return [...merged.values()].map((entry) => entry.row).sort((a, b) => b.views - a.views)
}
