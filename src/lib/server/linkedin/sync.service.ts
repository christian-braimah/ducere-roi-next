// Pulls the same LinkedIn Page figures the manual .xls exports carry, live
// from the Community Management API, and writes them into the very same
// Firestore docs the uploads write to (firestore/linkedinImports.repo.ts).
//
// That shape-matching is the point: SocialPage, linkedinStats and
// linkedinDaily keep reading `daily[].totalFollowers`,
// `daily[].impressionsTotal` and so on without knowing or caring whether a
// person uploaded a spreadsheet or the API filled it in. A sync replaces a
// kind's doc wholesale, exactly as a re-upload does, since each sync is a
// complete snapshot of its window rather than a delta.
//
// Field names below follow LinkedIn's versioned REST docs; the ones that
// differ per API version are read defensively (`?? null`) so a version bump
// degrades to a missing figure rather than a crash.
import type { AxiosInstance } from 'axios'
import { AppError } from '../AppError'
import {
  asLinkedInError,
  createLinkedInClient,
  encodeUrn,
  organizationUrn,
} from './client'
import type {
  ContentImport,
  FollowersImport,
  LinkedInBreakdownRow,
  LinkedInDailyRow,
  VisitorsImport,
} from './parseImport'
import * as linkedinImportsRepo from '../firestore/linkedinImports.repo'
import * as taxonomyRepo from '../firestore/linkedinTaxonomy.repo'
import type { TaxonomyResource } from '../firestore/linkedinTaxonomy.repo'

export type SyncRange = { from: string; to: string }

// LinkedIn's time-bound analytics endpoints only serve roughly the last 12
// months, and reject a range wider than that outright. Clamped here with a
// note rather than letting the API 400 the whole sync.
const MAX_LOOKBACK_DAYS = 365

function toMs(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`)
}

function toIsoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

// Rest.li time interval, written literally: its parentheses and colons must
// reach LinkedIn unencoded, which is why this is string concatenation and
// not URLSearchParams. `end` is pushed to the end of the day so the final
// day is included.
function timeIntervals(range: SyncRange): string {
  const start = toMs(range.from)
  const end = toMs(range.to) + 24 * 60 * 60 * 1000 - 1
  return `(timeRange:(start:${start},end:${end}),timeGranularityType:DAY)`
}

export function clampRange(range: SyncRange, today: string): { range: SyncRange; note: string | null } {
  const earliest = toIsoDay(toMs(today) - MAX_LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
  if (range.from >= earliest) return { range, note: null }
  return {
    range: { from: earliest, to: range.to },
    note: `LinkedIn only serves the last ${MAX_LOOKBACK_DAYS} days, so the sync starts at ${earliest}`,
  }
}

type Element = Record<string, unknown>

function elements(data: unknown): Element[] {
  const list = (data as { elements?: unknown })?.elements
  return Array.isArray(list) ? (list as Element[]) : []
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function dayOf(element: Element): string | null {
  const start = (element.timeRange as { start?: unknown } | undefined)?.start
  return typeof start === 'number' ? toIsoDay(start) : null
}

async function get(client: AxiosInstance, path: string, what: string): Promise<unknown> {
  try {
    const { data } = await client.get(path)
    return data
  } catch (err) {
    throw asLinkedInError(err, what)
  }
}

// Lifetime follower breakdowns come back as URN-keyed counts
// (urn:li:geo:90000049, urn:li:industry:43) with no display names.
function breakdown(rows: unknown, urnKey: string): LinkedInBreakdownRow[] {
  if (!Array.isArray(rows)) return []
  return rows
    .map((row) => {
      const counts = (row as Element).followerCounts as Element | undefined
      return {
        label: String((row as Element)[urnKey] ?? ''),
        count: num(counts?.organicFollowerCount) + num(counts?.paidFollowerCount),
      }
    })
    .filter((row) => row.label !== '')
    .sort((a, b) => b.count - a.count)
}

// At most one lookup call per resource per sync. Development Tier's quota
// for these is 2 calls PER DAY for the whole app (geo-BATCH_GET /
// industries-BATCH_GET), so a sync spends one and leaves one spare; the
// cache means later syncs usually spend none. Ids beyond a single batch
// resolve on subsequent syncs rather than by burning the day's budget at
// once.
const LOOKUP_BATCH = 50

// Resolves taxonomy URNs to display names, cache first. Geo and industry
// are the two the Social page shows, and both have a lookup endpoint on
// this product; seniority and function have none, so those rows keep their
// URN. Verified against live responses: /geo answers with
// defaultLocalizedName.value and /industries with name.localized.en_US —
// different shapes, same job.
async function lookupNames(
  client: AxiosInstance,
  resource: TaxonomyResource,
  rows: LinkedInBreakdownRow[],
): Promise<Map<string, string>> {
  const names = new Map(Object.entries(await taxonomyRepo.getNames(resource)))
  const ids = Array.from(new Set(rows.map((row) => row.label.split(':').pop() ?? '')))
    .filter((id) => id !== '' && !names.has(id))
  if (ids.length === 0) return names

  // Biggest rows first, so the labels that actually reach the page (the
  // top location and top industry tiles) are the ones resolved first when
  // there are more ids than one batch holds.
  const batch = ids.slice(0, LOOKUP_BATCH)
  const resolved: Record<string, string> = {}

  try {
    const { data } = await client.get(`/${resource}?ids=List(${batch.join(',')})&locale=(language:en,country:US)`)
    const results = ((data as { results?: Record<string, Element> }).results) ?? {}
    Object.entries(results).forEach(([id, value]) => {
      const geo = (value.defaultLocalizedName as Element | undefined)?.value
      const industry = ((value.name as Element | undefined)?.localized as Element | undefined)?.en_US
      const name = typeof geo === 'string' ? geo : typeof industry === 'string' ? industry : null
      if (name) {
        resolved[id] = name
        names.set(id, name)
      }
    })
    await taxonomyRepo.addNames(resource, resolved)
  } catch (err) {
    // A failed lookup — including the daily quota being spent — costs
    // labels, not figures. The rows keep their URN, whatever is already
    // cached is still applied, and the next sync tries again.
    console.error(`LinkedIn ${resource} lookup failed:`, err instanceof Error ? err.message : err)
  }

  return names
}

function withNames(rows: LinkedInBreakdownRow[], names: Map<string, string>): LinkedInBreakdownRow[] {
  return rows.map((row) => ({ ...row, label: names.get(row.label.split(':').pop() ?? '') ?? row.label }))
}

// Followers: daily gains, plus the lifetime breakdowns (a second call —
// LinkedIn returns breakdowns only when the request carries no
// timeIntervals, and daily rows only when it does).
async function fetchFollowers(client: AxiosInstance, urn: string, range: SyncRange): Promise<FollowersImport> {
  const base = `/organizationalEntityFollowerStatistics?q=organizationalEntity&organizationalEntity=${encodeUrn(urn)}`
  const [timed, lifetime] = await Promise.all([
    get(client, `${base}&timeIntervals=${timeIntervals(range)}`, 'follower statistics'),
    get(client, base, 'follower breakdowns'),
  ])

  const daily: LinkedInDailyRow[] = elements(timed)
    .map((element): LinkedInDailyRow | null => {
      const date = dayOf(element)
      if (!date) return null
      const gains = element.followerGains as Element | undefined
      const organic = num(gains?.organicFollowerGain)
      const paid = num(gains?.paidFollowerGain)
      // `totalFollowers` is the uploaded export's column name for new
      // followers on the day (organic + sponsored), not a running total —
      // matched here so dailyFigure() sums the same thing either way.
      return { date, totalFollowers: organic + paid, organicFollowers: organic, sponsoredFollowers: paid }
    })
    .filter((row): row is LinkedInDailyRow => row !== null)
    .sort((a, b) => a.date.localeCompare(b.date))

  const first = elements(lifetime)[0] ?? {}
  // `followerCountsByGeo` is metro-level ("Los Angeles Metropolitan Area"),
  // matching what the uploaded Followers export calls Location;
  // `followerCountsByGeoCountry` is the coarser country roll-up, kept
  // alongside it rather than instead of it.
  const location = breakdown(first.followerCountsByGeo, 'geo')
  const country = breakdown(first.followerCountsByGeoCountry, 'geo')
  const industry = breakdown(first.followerCountsByIndustry, 'industry')

  const [geoNames, industryNames] = await Promise.all([
    lookupNames(client, 'geo', [...location, ...country]),
    lookupNames(client, 'industries', industry),
  ])

  return {
    kind: 'followers',
    source: 'api',
    uploadedAt: new Date().toISOString(),
    daily,
    breakdowns: {
      location: withNames(location, geoNames),
      country: withNames(country, geoNames),
      industry: withNames(industry, industryNames),
      // No lookup endpoint for these two on this product, so they stay as
      // URNs; nothing on the Social page reads them today.
      seniority: breakdown(first.followerCountsBySeniority, 'seniority'),
      jobFunction: breakdown(first.followerCountsByFunction, 'function'),
      companySize: breakdown(first.followerCountsByStaffCountRange, 'staffCountRange'),
    },
  }
}

// Visitors: Page views and unique visitors per day.
async function fetchVisitors(client: AxiosInstance, urn: string, range: SyncRange): Promise<VisitorsImport> {
  const path = `/organizationPageStatistics?q=organization&organization=${encodeUrn(urn)}&timeIntervals=${timeIntervals(range)}`
  const data = await get(client, path, 'page statistics')

  const daily: LinkedInDailyRow[] = elements(data)
    .map((element): LinkedInDailyRow | null => {
      const date = dayOf(element)
      if (!date) return null
      const views = ((element.totalPageStatistics as Element | undefined)?.views as Element | undefined) ?? {}
      const all = (views.allPageViews as Element | undefined) ?? {}
      return {
        date,
        totalPageViewsTotal: num(all.pageViews),
        totalUniqueVisitorsTotal: num(all.uniquePageViews),
      }
    })
    .filter((row): row is LinkedInDailyRow => row !== null)
    .sort((a, b) => a.date.localeCompare(b.date))

  return { kind: 'visitors', source: 'api', uploadedAt: new Date().toISOString(), daily, breakdowns: {} }
}

type ShareStats = {
  impressionCount: number
  clickCount: number
  likeCount: number
  commentCount: number
  shareCount: number
  engagement: number | null
}

function shareStats(element: Element): ShareStats {
  const stats = (element.totalShareStatistics as Element | undefined) ?? {}
  return {
    impressionCount: num(stats.impressionCount),
    clickCount: num(stats.clickCount),
    likeCount: num(stats.likeCount),
    commentCount: num(stats.commentCount),
    shareCount: num(stats.shareCount),
    engagement: typeof stats.engagement === 'number' ? stats.engagement : null,
  }
}

// Per-post lifetime stats. LinkedIn splits these by post type: a post whose
// id is urn:li:share:* is queried with `shares=List(...)`, urn:li:ugcPost:*
// with `ugcPosts=List(...)`. Batched 20 at a time — the List() form has a
// URL-length ceiling well below a year of posting.
async function fetchPostStats(
  client: AxiosInstance,
  urn: string,
  postUrns: string[],
): Promise<Map<string, ShareStats>> {
  const byUrn = new Map<string, ShareStats>()
  const groups: Array<{ param: string; urns: string[] }> = [
    { param: 'shares', urns: postUrns.filter((id) => id.includes(':share:')) },
    { param: 'ugcPosts', urns: postUrns.filter((id) => id.includes(':ugcPost:')) },
  ]

  for (const group of groups) {
    for (let i = 0; i < group.urns.length; i += 20) {
      const batch = group.urns.slice(i, i + 20)
      const list = batch.map(encodeUrn).join(',')
      const path =
        `/organizationalEntityShareStatistics?q=organizationalEntity` +
        `&organizationalEntity=${encodeUrn(urn)}&${group.param}=List(${list})`
      const data = await get(client, path, 'post statistics')
      elements(data).forEach((element) => {
        const id = String(element.share ?? element.ugcPost ?? '')
        if (id) byUrn.set(id, shareStats(element))
      })
    }
  }

  return byUrn
}

// Content: daily impressions for the Page, plus the posts themselves with
// their own lifetime stats — the two halves of the uploaded Content export
// ("Metrics" and "All posts" sheets).
async function fetchContent(client: AxiosInstance, urn: string, range: SyncRange): Promise<ContentImport> {
  const dailyPath =
    `/organizationalEntityShareStatistics?q=organizationalEntity` +
    `&organizationalEntity=${encodeUrn(urn)}&timeIntervals=${timeIntervals(range)}`
  const postsPath = `/posts?author=${encodeUrn(urn)}&q=author&count=100&sortBy=LAST_MODIFIED`

  const [dailyData, postsData] = await Promise.all([
    get(client, dailyPath, 'share statistics'),
    get(client, postsPath, 'posts'),
  ])

  const daily: LinkedInDailyRow[] = elements(dailyData)
    .map((element): LinkedInDailyRow | null => {
      const date = dayOf(element)
      if (!date) return null
      const stats = shareStats(element)
      return {
        date,
        impressionsTotal: stats.impressionCount,
        clicksTotal: stats.clickCount,
        reactionsTotal: stats.likeCount,
        commentsTotal: stats.commentCount,
        repostsTotal: stats.shareCount,
      }
    })
    .filter((row): row is LinkedInDailyRow => row !== null)
    .sort((a, b) => a.date.localeCompare(b.date))

  const published = elements(postsData)
    .map((post) => {
      const id = String(post.id ?? '')
      const createdAt = typeof post.createdAt === 'number' ? post.createdAt : null
      return { id, createdDate: createdAt ? toIsoDay(createdAt) : null, commentary: String(post.commentary ?? '') }
    })
    .filter((post) => post.id !== '' && post.createdDate !== null)
    // The posts endpoint pages by recency, not by date range; the window is
    // applied here so a sync's posts match its daily rows.
    .filter((post) => post.createdDate! >= range.from && post.createdDate! <= range.to)

  const stats = await fetchPostStats(client, urn, published.map((post) => post.id))

  const posts = published.map((post) => {
    const postStats = stats.get(post.id)
    const impressions = postStats?.impressionCount ?? 0
    const interactions = (postStats?.likeCount ?? 0) + (postStats?.commentCount ?? 0) + (postStats?.shareCount ?? 0)
    // The numeric part of the activity URN is what the uploaded export's
    // post links embed, and what derivePostId() keys posts by — same id
    // shape, so a post keeps its identity across upload and API sync.
    const activityId = post.id.split(':').pop() ?? post.id
    return {
      id: activityId,
      createdDate: post.createdDate,
      // The export calls this "Post title": its first line of text.
      postTitle: post.commentary.split('\n')[0].slice(0, 200),
      postLink: `https://www.linkedin.com/feed/update/${post.id}/`,
      impressions,
      clicks: postStats?.clickCount ?? 0,
      likes: postStats?.likeCount ?? 0,
      comments: postStats?.commentCount ?? 0,
      reposts: postStats?.shareCount ?? 0,
      // Exports give engagement rate as a fraction (0.052 = 5.2%), which is
      // what SocialPage's formatRate expects — LinkedIn's own `engagement`
      // field is already that fraction, with a local fallback.
      engagementRate: postStats?.engagement ?? (impressions > 0 ? interactions / impressions : null),
    }
  })

  return { kind: 'content', source: 'api', uploadedAt: new Date().toISOString(), daily, posts }
}

export type SyncResult = {
  syncedAt: string
  range: SyncRange
  note: string | null
  counts: { followers: number; visitors: number; content: number; posts: number }
}

// One sync = three kinds refreshed together, so the Social page can never
// show followers from today next to impressions from a month ago.
export async function syncLinkedIn(projectId: string, requested: SyncRange, today: string): Promise<SyncResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requested.from) || !/^\d{4}-\d{2}-\d{2}$/.test(requested.to)) {
    throw new AppError(400, 'from and to must be YYYY-MM-DD dates')
  }
  if (requested.from > requested.to) {
    throw new AppError(400, 'from must not be after to')
  }

  const { range, note } = clampRange(requested, today)
  const client = await createLinkedInClient(projectId)
  const urn = organizationUrn()

  const [followers, visitors, content] = await Promise.all([
    fetchFollowers(client, urn, range),
    fetchVisitors(client, urn, range),
    fetchContent(client, urn, range),
  ])

  await Promise.all([
    linkedinImportsRepo.setImport(projectId, 'followers', followers),
    linkedinImportsRepo.setImport(projectId, 'visitors', visitors),
    linkedinImportsRepo.setImport(projectId, 'content', content),
  ])

  return {
    syncedAt: new Date().toISOString(),
    range,
    note,
    counts: {
      followers: followers.daily.length,
      visitors: visitors.daily.length,
      content: content.daily.length,
      posts: content.posts.length,
    },
  }
}
