// GA4 property id, health check + live report queries — calls into ./client.ts.
//
// Auth model reminder: unlike HubSpot (API key) and LinkedIn (per-user OAuth
// token), there is no per-user GA4 credential to store. The whole API
// already authenticates to Google Cloud as one shared service account via
// Application Default Credentials (the same one firebaseAdmin.ts uses for
// Firebase Admin). The human user manually grants that service account
// "Viewer" access to a GA4 property in Google Analytics Admin, outside this
// app. The property is set once for the whole app in GA4_PROPERTY_ID (see
// gaPropertyId() below), so there is nothing to store per user, and no
// Secret Manager involvement, in contrast to server/hubspot and
// server/linkedin.
import analyticsDataClient from './client'
import { AppError } from '../AppError'
import { getEnv } from '../env'
import { normalizeGaPropertyId } from '../workspaceConfig'
import { botReason, type BotReason } from './botTraffic'
import { mergePagesByHost } from './mergePages'
import { resolveReportRange } from './reportRange'
import { isServiceAreaCity } from '../qualifiedLead'
import { bucketKeys, granularityFor, isoWeekStart, reportingToday, type Granularity } from '@/lib/monthRange'

// Runs the smallest possible GA4 report against a property to confirm our
// shared service account can actually read it. This is the only way to
// verify access: GA4 has no separate "check permissions" endpoint, and
// GA4_PROPERTY_ID is just a number that could be mistyped or that the
// service account was never granted Viewer on.
async function validateConnection(propertyId: string) {
  try {
    await analyticsDataClient.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [{ startDate: 'yesterday', endDate: 'today' }],
      metrics: [{ name: 'sessions' }],
    })
  } catch {
    // Deliberately swallow the raw Google API error (its message can leak
    // internal details and varies a lot: 403 permission denied, 400 invalid
    // property, 404 unknown property, etc.) and report a single actionable
    // 400 instead. This is a client error, not a server bug — a bad or
    // unauthorized property shouldn't surface as a 500.
    throw new AppError(
      400,
      'Could not access the GA4 property in GA4_PROPERTY_ID. Make sure the id is right and the service account has been granted Viewer access to it in Google Analytics Admin.',
    )
  }
}

// Ducere's GA4 property for the whole app, from GA4_PROPERTY_ID (see
// workspaceConfig.ts for the accepted forms), or null when it isn't set.
// There is no connect step: nobody can point the shared service account at
// a property from the app.
export function gaPropertyId(): string | null {
  return normalizeGaPropertyId(getEnv().ga4PropertyId)
}

// The message for every place that needs GA4 when it isn't set. Keeps the
// words "not connected", which is how the client recognises this state
// (see isNotConnected in src/lib/pageStatus.ts).
export const GA_NOT_SET_UP =
  'Google Analytics is not connected: it isn’t set up on the server yet. Set GA4_PROPERTY_ID and redeploy.'

// Bounce rate (fraction, e.g. 0.68 for 68%) at or above this line is
// considered "worth flagging" to a human as something to fix first. This is
// a deliberate, somewhat arbitrary product threshold — not a GA4 concept —
// chosen so the "fix this" UI card only ever appears for pages that are
// genuinely bad, rather than lighting up on every request just because
// *some* page always has the numerically highest bounce rate among the top
// 10. A 40-50% bounce rate on a normal page is unremarkable; anything at or
// above 50% is worth a human's attention.
const FIX_FIRST_BOUNCE_RATE_THRESHOLD = 0.5

// Formats a JS Date as the ISO calendar date GA4's API also accepts
// ('YYYY-MM-DD'), using UTC so the result doesn't drift with the server's
// local timezone.
function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

type TopPage = {
  pageTitle: string
  url: string | null
  views: number
  activeUsers: number
  events: number
  bounceRate: number
}

function pageUrl(hostName: string, path: string): string | null {
  if (!path || path === '(not set)') return null
  if (/^https?:\/\//i.test(path)) return path
  if (!hostName || hostName === '(not set)') return path.startsWith('/') ? path : `/${path}`
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `https://${hostName}${normalizedPath}`
}

// Live GA4 report data for the Executive Website Summary view — queried on
// demand rather than cached/copied into Firestore, since GA4's Data API is
// fast enough for request-time use and there's no need to duplicate
// Google's own data warehouse into ours.
export async function getWebsiteMetrics(
  propertyId: string,
  { startDate, endDate }: { startDate?: string; endDate?: string } = {},
) {
  // GA4 itself is happy to accept relative date strings ('28daysAgo',
  // 'today') directly in the report request, but this response needs to
  // hand the *caller* back the real ISO dates that range resolved to (a
  // frontend "Aug 26 - Aug 23" style label can't be built from the literal
  // string '28daysAgo'). Rather than compute the range twice, resolve real
  // ISO dates up front and use the same values for both. Explicit
  // caller-supplied dates are assumed to already be ISO and pass straight
  // through.
  // (See reportRange.ts; the metrics route resolves the same range up front.)
  const { from: resolvedStartDate, to: resolvedEndDate } = resolveReportRange({ startDate, endDate })
  const range = { startDate: resolvedStartDate, endDate: resolvedEndDate }

  const [summaryReport, pageReport] = await Promise.all([
    // Aggregate report with NO dimensions: a single row totalling the whole
    // date range, used for the top-level "at a glance" numbers.
    analyticsDataClient.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [range],
      metrics: [
        { name: 'activeUsers' },
        { name: 'newUsers' },
        { name: 'userEngagementDuration' },
        { name: 'eventCount' },
        { name: 'screenPageViews' },
      ],
    }),
    // Per-page breakdown, sorted and capped by GA4 itself. `limit: 10` is
    // passed to the API request rather than fetching everything and
    // .slice(0, 10)-ing the rows client-side.
    analyticsDataClient.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [range],
      dimensions: [{ name: 'pageTitle' }, { name: 'hostName' }, { name: 'pagePathPlusQueryString' }],
      metrics: [
        { name: 'screenPageViews' },
        { name: 'activeUsers' },
        { name: 'eventCount' },
        { name: 'bounceRate' },
      ],
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      // More than the 10 shown: rows for the same page on www. and the bare
      // domain are merged below, which can leave fewer than 10.
      limit: 50,
    }),
  ])

  // runReport() returns [response, request, rawResponse] — only the first
  // element (the actual report) is needed here.
  const [summaryResponse] = summaryReport
  const [pageResponse] = pageReport

  // The summary report has no dimensions, so it always comes back as either
  // zero rows (a brand-new property with no data yet) or exactly one row
  // totalling the date range.
  const summaryRow = (summaryResponse.rows || [])[0]
  const activeUsers = summaryRow ? Number(summaryRow.metricValues?.[0]?.value) : 0
  const newUsers = summaryRow ? Number(summaryRow.metricValues?.[1]?.value) : 0
  const userEngagementDuration = summaryRow ? Number(summaryRow.metricValues?.[2]?.value) : 0
  const eventCount = summaryRow ? Number(summaryRow.metricValues?.[3]?.value) : 0

  // GA4 has no built-in "average engagement time per active user" metric —
  // only the raw total (userEngagementDuration, in seconds, summed across
  // all users) and activeUsers as separate metrics — so the average has to
  // be derived here by dividing one by the other. Guard against a
  // zero-active-users property (e.g. an empty date range) to avoid NaN.
  const avgEngagementSeconds = activeUsers > 0 ? Math.round(userEngagementDuration / activeUsers) : 0

  const pageRows = (pageResponse.rows || []).map((row) => ({
    pageTitle: String(row.dimensionValues?.[0]?.value),
    hostName: String(row.dimensionValues?.[1]?.value || ''),
    path: String(row.dimensionValues?.[2]?.value || ''),
    views: Number(row.metricValues?.[0]?.value),
    activeUsers: Number(row.metricValues?.[1]?.value),
    events: Number(row.metricValues?.[2]?.value),
    // Kept as the raw fraction GA4 returns (e.g. 0.37 for 37%), not
    // multiplied by 100 — turning a fraction into a percentage for display
    // is a frontend formatting concern, not something this service should
    // bake in.
    bounceRate: Number(row.metricValues?.[3]?.value),
  }))
  // The same page on www. and the bare domain counts as one page.
  const topPages: TopPage[] = mergePagesByHost(pageRows)
    .slice(0, 10)
    .map(({ hostName, path, ...page }) => ({ ...page, url: pageUrl(hostName, path) }))

  // A "Not Found" / 404 page title showing up in the top 10 by views is a
  // strong signal of broken inbound links or a bad redirect, so it's
  // surfaced as its own explicit warning rather than left for someone to
  // notice buried in the topPages list.
  const notFoundWarning = topPages.find((page) => /not.?found/i.test(page.pageTitle)) || null

  const largestEntryPoint =
    topPages.length > 0 ? { pageTitle: topPages[0].pageTitle, url: topPages[0].url, views: topPages[0].views } : null

  // "Fix first" surfaces whichever top-10 page has the worst bounce rate,
  // but only when that rate clears FIX_FIRST_BOUNCE_RATE_THRESHOLD.
  const worstBouncePage = topPages.reduce<TopPage | null>(
    (worst, page) => (!worst || page.bounceRate > worst.bounceRate ? page : worst),
    null,
  )
  const fixFirst =
    worstBouncePage && worstBouncePage.bounceRate >= FIX_FIRST_BOUNCE_RATE_THRESHOLD ? worstBouncePage : null

  return {
    range: { from: resolvedStartDate, to: resolvedEndDate },
    summary: {
      activeUsers,
      newUsers,
      avgEngagementSeconds,
      eventCount,
      topPage: largestEntryPoint,
    },
    topPages,
    notFoundWarning,
    pagesToActOn: {
      largestEntryPoint,
      fixFirst,
    },
  }
}

export type BlogPost = {
  /** Normalised path, e.g. "/blog/beyond-60-40-modern-portfolio-construction". */
  path: string
  title: string
  url: string | null
  views: number
  /** Active users who read it. */
  readers: number
  /** Average engagement time per reader, in seconds. */
  avgEngagementSeconds: number
  /** Sessions that started on the post (arrived from search, email, social). */
  entrances: number
  /** The first day GA4 recorded a view of the post ('YYYY-MM-DD'): roughly when it was published. */
  firstViewed: string | null
}

// How far back to look for a post's first view. GA4 property history for
// this site is shorter than this, so older posts just read as "before".
const BLOG_FIRST_VIEW_LOOKBACK = '730daysAgo'

// One post can show up under several paths (".html", a trailing slash, an
// old /insights/ address, upper case); they're counted as one.
function blogKey(path: string): string {
  return path
    .split('?')[0]
    .toLowerCase()
    .replace(/\.html$/, '')
    .replace(/\/$/, '')
    .replace(/^\/insights\//, '/blog/')
}

// Per-post performance for blog posts (pages under /blog/) in the range,
// busiest first. Readers are summed across a post's path variants, which
// can count someone twice if they hit two variants; rare in practice.
export async function getBlogPerformance(
  propertyId: string,
  { startDate, endDate }: { startDate: string; endDate: string },
): Promise<BlogPost[]> {
  const blogPaths = (fieldName: string) => ({
    orGroup: {
      expressions: ['/blog/', '/insights/'].map((value) => ({
        filter: { fieldName, stringFilter: { matchType: 'BEGINS_WITH' as const, value } },
      })),
    },
  })
  // Entrances come from the landing-page report: GA4's `entrances` metric
  // isn't available through the Data API for this property.
  const [[report], [landings], [firstViews]] = await Promise.all([
    analyticsDataClient.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: 'pagePath' }, { name: 'pageTitle' }, { name: 'hostName' }],
      metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }, { name: 'userEngagementDuration' }],
      dimensionFilter: blogPaths('pagePath'),
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      limit: 500,
    }),
    analyticsDataClient.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: 'landingPage' }],
      metrics: [{ name: 'sessions' }],
      dimensionFilter: blogPaths('landingPage'),
      limit: 500,
    }),
    // Views per post per day over two years, for each post's first day:
    // without it a post published mid-period looks like it grew, when the
    // earlier period just had fewer days of it.
    analyticsDataClient.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [{ startDate: BLOG_FIRST_VIEW_LOOKBACK, endDate }],
      dimensions: [{ name: 'pagePath' }, { name: 'date' }],
      metrics: [{ name: 'screenPageViews' }],
      dimensionFilter: blogPaths('pagePath'),
      limit: 25000,
    }),
  ])
  const firstViewedByPost = new Map<string, string>()
  for (const row of firstViews.rows || []) {
    const key = blogKey(String(row.dimensionValues?.[0]?.value || ''))
    const raw = String(row.dimensionValues?.[1]?.value || '')
    const date = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
    const known = firstViewedByPost.get(key)
    if (!known || date < known) firstViewedByPost.set(key, date)
  }
  const entrancesByPost = new Map<string, number>()
  for (const row of landings.rows || []) {
    const key = blogKey(String(row.dimensionValues?.[0]?.value || ''))
    entrancesByPost.set(key, (entrancesByPost.get(key) ?? 0) + (Number(row.metricValues?.[0]?.value) || 0))
  }

  const posts = new Map<string, BlogPost & { engagement: number; topViews: number }>()
  for (const row of report.rows || []) {
    const rawPath = String(row.dimensionValues?.[0]?.value || '')
    const key = blogKey(rawPath)
    if (key === '/blog' || key === '') continue
    const views = Number(row.metricValues?.[0]?.value) || 0
    const readers = Number(row.metricValues?.[1]?.value) || 0
    const engagement = Number(row.metricValues?.[2]?.value) || 0
    const title = String(row.dimensionValues?.[1]?.value || '').trim()
    // A mistyped or removed address serves the 404 page: not a post.
    if (/not.?found/i.test(title)) continue
    const host = String(row.dimensionValues?.[2]?.value || '')
    const post = posts.get(key)
    if (!post) {
      posts.set(key, {
        path: key,
        title: title && title !== '(not set)' ? title : key,
        url: pageUrl(host, key),
        views,
        readers,
        engagement,
        entrances: entrancesByPost.get(key) ?? 0,
        avgEngagementSeconds: 0,
        firstViewed: null,
        topViews: views,
      })
      continue
    }
    post.views += views
    post.readers += readers
    post.engagement += engagement
    // The busiest variant's title and address stand for the post.
    if (views > post.topViews && title && title !== '(not set)') {
      post.topViews = views
      post.title = title
      post.url = pageUrl(host, key)
    }
  }
  return [...posts.values()]
    .map((post) => ({
      path: post.path,
      title: post.title,
      url: post.url,
      views: post.views,
      readers: post.readers,
      avgEngagementSeconds: post.readers > 0 ? Math.round(post.engagement / post.readers) : 0,
      entrances: post.entrances,
      firstViewed: firstViewedByPost.get(post.path) ?? null,
    }))
    .sort((a, b) => b.views - a.views)
}

export type CityTraffic = {
  city: string
  region: string
  country: string
  activeUsers: number
  sessions: number
  /** Fraction of sessions that were engaged, e.g. 0.62. */
  engagementRate: number
  /** The channel that brought the most sessions from this city, e.g. "Organic Search". */
  topSource: string | null
  /** Set when the traffic looks like crawlers rather than people (see botTraffic.ts). */
  likelyBot: BotReason | null
  /** In Orange County or Clark County, the same cities that qualify a lead. */
  inServiceArea: boolean
}

// Active users per city, each with the channel most of its sessions came
// from and a likely-bot flag. Two reports: city totals (so users aren't
// double counted across channels) and city × channel (for the top source).
export async function getUsersByCity(
  propertyId: string,
  { startDate, endDate }: { startDate: string; endDate: string },
  limit = 25,
): Promise<CityTraffic[]> {
  const property = `properties/${propertyId}`
  const dateRanges = [{ startDate, endDate }]
  const [[cityReport], [channelReport]] = await Promise.all([
    analyticsDataClient.runReport({
      property,
      dateRanges,
      dimensions: [{ name: 'city' }, { name: 'region' }, { name: 'country' }],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'engagementRate' }],
      orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
      limit,
    }),
    analyticsDataClient.runReport({
      property,
      dateRanges,
      dimensions: [{ name: 'city' }, { name: 'region' }, { name: 'sessionDefaultChannelGroup' }],
      metrics: [{ name: 'sessions' }],
      orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
      limit: 1000,
    }),
  ])

  // Rows are sorted by sessions, so the first channel seen per city is its top one.
  const topSource = new Map<string, string>()
  for (const row of channelReport.rows || []) {
    const key = `${row.dimensionValues?.[0]?.value}|${row.dimensionValues?.[1]?.value}`
    if (!topSource.has(key)) topSource.set(key, String(row.dimensionValues?.[2]?.value || ''))
  }

  return (cityReport.rows || []).map((row) => {
    const city = String(row.dimensionValues?.[0]?.value || '(not set)')
    const region = String(row.dimensionValues?.[1]?.value || '')
    const sessions = Number(row.metricValues?.[1]?.value) || 0
    const engagementRate = Number(row.metricValues?.[2]?.value) || 0
    return {
      city,
      region,
      country: String(row.dimensionValues?.[2]?.value || ''),
      activeUsers: Number(row.metricValues?.[0]?.value) || 0,
      sessions,
      engagementRate,
      topSource: topSource.get(`${city}|${region}`) || null,
      likelyBot: botReason({ city, region, sessions, engagementRate }),
      inServiceArea: isServiceAreaCity(city, region),
    }
  })
}

// Just the two user totals for a date range — the AI overview's quarter
// comparison needs these for up to six ranges, so it skips
// getWebsiteMetrics()'s per-page report. Active users are unique per range
// and can't be summed across months, hence one report per range.
export async function getUserTotals(
  propertyId: string,
  { startDate, endDate }: { startDate: string; endDate: string },
): Promise<{ activeUsers: number; newUsers: number }> {
  const [report] = await analyticsDataClient.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [{ startDate, endDate }],
    metrics: [{ name: 'activeUsers' }, { name: 'newUsers' }],
  })
  const row = (report.rows || [])[0]
  return {
    activeUsers: row ? Number(row.metricValues?.[0]?.value) || 0 : 0,
    newUsers: row ? Number(row.metricValues?.[1]?.value) || 0 : 0,
  }
}

// GA4 dimension for each chart step. Unique users can't be added up
// across days, so each step asks GA4 for its own buckets.
const GRANULARITY_DIMENSION: Record<Granularity, string> = {
  day: 'date',
  week: 'isoYearIsoWeek',
  month: 'yearMonth',
}

// GA4's bucket value ("20261003", "202640", "202610") as this app's bucket
// key (see bucketKey in monthRange.ts).
function bucketFromDimension(raw: string, granularity: Granularity, rangeFrom: string): string {
  if (granularity === 'day') return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
  if (granularity === 'month') return `${raw.slice(0, 4)}-${raw.slice(4, 6)}`
  const monday = isoWeekStart(Number(raw.slice(0, 4)), Number(raw.slice(4, 6)))
  return monday < rangeFrom ? rangeFrom : monday
}

// A chart range ends today at the latest: later days have no data and
// would draw as a cliff to zero.
function chartRange(range: { from: string; to: string }): { from: string; to: string } | null {
  const today = reportingToday()
  const to = range.to < today ? range.to : today
  return range.from <= to ? { from: range.from, to } : null
}

export type UserGrowth = {
  granularity: Granularity
  /** `period` is the bucket: 'YYYY-MM-DD' for a day or a week's first day, 'YYYY-MM' for a month. */
  points: Array<{ period: string; activeUsers: number; newUsers: number }>
}

// Active and new users over the selected range, one point per day, week
// or month depending on its length (granularityFor). Buckets with no
// activity are filled in rather than left as gaps.
export async function getWebsiteGrowth(
  propertyId: string,
  range: { from: string; to: string },
): Promise<UserGrowth> {
  const granularity = granularityFor(range.from, range.to)
  const span = chartRange(range)
  if (!span) return { granularity, points: [] }

  const [report] = await analyticsDataClient.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [{ startDate: span.from, endDate: span.to }],
    dimensions: [{ name: GRANULARITY_DIMENSION[granularity] }],
    metrics: [{ name: 'activeUsers' }, { name: 'newUsers' }],
  })

  const byBucket = new Map<string, { activeUsers: number; newUsers: number }>()
  ;(report.rows || []).forEach((row) => {
    const bucket = bucketFromDimension(String(row.dimensionValues?.[0]?.value), granularity, span.from)
    byBucket.set(bucket, {
      activeUsers: Number(row.metricValues?.[0]?.value) || 0,
      newUsers: Number(row.metricValues?.[1]?.value) || 0,
    })
  })

  return {
    granularity,
    points: bucketKeys(span.from, span.to, granularity).map((period) => ({
      period,
      ...(byBucket.get(period) || { activeUsers: 0, newUsers: 0 }),
    })),
  }
}

// Capped at 2 named channels + "Other" (3 series total) to keep the
// traffic chart readable.
const TOP_CHANNEL_COUNT = 2
const OTHER_CHANNEL_LABEL = 'Other'

export type ChannelGrowth = {
  granularity: Granularity
  channels: string[]
  points: Array<{ period: string; [channel: string]: number | string }>
}

// Sessions over the selected range by GA4's channel grouping, bucketed the
// same way as getWebsiteGrowth. Ranks channels by total sessions across the
// range and keeps the top TOP_CHANNEL_COUNT, folding the rest into "Other".
export async function getTrafficByChannel(
  propertyId: string,
  range: { from: string; to: string },
): Promise<ChannelGrowth> {
  const granularity = granularityFor(range.from, range.to)
  const span = chartRange(range)
  if (!span) return { granularity, channels: [], points: [] }

  const [report] = await analyticsDataClient.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [{ startDate: span.from, endDate: span.to }],
    dimensions: [{ name: GRANULARITY_DIMENSION[granularity] }, { name: 'sessionDefaultChannelGroup' }],
    metrics: [{ name: 'sessions' }],
  })

  const rows = (report.rows || []).map((row) => ({
    period: bucketFromDimension(String(row.dimensionValues?.[0]?.value), granularity, span.from),
    channel: String(row.dimensionValues?.[1]?.value) || 'Unassigned',
    sessions: Number(row.metricValues?.[0]?.value) || 0,
  }))

  const totalsByChannel = new Map<string, number>()
  rows.forEach((row) => totalsByChannel.set(row.channel, (totalsByChannel.get(row.channel) || 0) + row.sessions))

  const topChannels = [...totalsByChannel.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_CHANNEL_COUNT)
    .map(([channel]) => channel)
  const hasOther = totalsByChannel.size > topChannels.length
  const channels = hasOther ? [...topChannels, OTHER_CHANNEL_LABEL] : topChannels

  const points = bucketKeys(span.from, span.to, granularity).map((period) => {
    const point: { period: string; [channel: string]: number | string } = { period }
    channels.forEach((channel) => {
      point[channel] = 0
    })
    return point
  })
  const pointByPeriod = new Map(points.map((point) => [point.period, point]))

  rows.forEach((row) => {
    const point = pointByPeriod.get(row.period)
    if (!point) return
    const bucket = topChannels.includes(row.channel) ? row.channel : OTHER_CHANNEL_LABEL
    point[bucket] = (Number(point[bucket]) || 0) + row.sessions
  })

  return { granularity, channels, points }
}

export type CampaignSessionStat = {
  campaignName: string
  sessions: number
}

// Sessions grouped by GA4's `sessionCampaignName` dimension — for the
// Advertising page's "sessions per campaign" column. This only comes back
// populated for sessions that carried a UTM `utm_campaign` (or Google
// Ads' own auto-tagging, if GA4 and the Google Ads account are linked in
// Google's UI) matching the Ads campaign name; unmatched traffic groups
// under GA4's own '(not set)' bucket, which callers should treat as "no
// attributable sessions" rather than a real campaign.
export async function getSessionsByCampaign(
  propertyId: string,
  { startDate, endDate }: { startDate?: string; endDate?: string } = {},
): Promise<{ range: { from: string; to: string }; byCampaign: CampaignSessionStat[] }> {
  const today = new Date()
  const twentyEightDaysAgo = new Date(today)
  twentyEightDaysAgo.setUTCDate(twentyEightDaysAgo.getUTCDate() - 28)

  const resolvedStartDate = startDate || toIsoDate(twentyEightDaysAgo)
  const resolvedEndDate = endDate || toIsoDate(today)

  const [report] = await analyticsDataClient.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [{ startDate: resolvedStartDate, endDate: resolvedEndDate }],
    dimensions: [{ name: 'sessionCampaignName' }],
    metrics: [{ name: 'sessions' }],
  })

  const byCampaign: CampaignSessionStat[] = (report.rows || []).map((row) => ({
    campaignName: String(row.dimensionValues?.[0]?.value),
    sessions: Number(row.metricValues?.[0]?.value) || 0,
  }))

  return { range: { from: resolvedStartDate, to: resolvedEndDate }, byCampaign }
}

// "Sync" for GA4 is a freshness/health check, not a data-copy step: unlike
// HubSpot/LinkedIn (where sync pulls campaigns/deals/ad spend into our own
// costs/returns records), GA4 metrics are queried live on every
// GET /metrics request via getWebsiteMetrics() above rather than cached in
// Firestore. Re-running validateConnection() here confirms the connection
// still works and gives GET /:provider/sync-status something meaningful to
// report.
export async function sync(propertyId: string) {
  await validateConnection(propertyId)
  return { synced: true, checkedAt: new Date().toISOString() }
}
