import { apiFetch } from './apiClient'

export type MetricsDateRange = {
  from: string
  to: string
}

export type PageViewsSummary = {
  pageTitle: string
  url: string | null
  views: number
}

export type WebsiteSummary = {
  activeUsers: number
  newUsers: number
  avgEngagementSeconds: number
  eventCount: number
  topPage: PageViewsSummary | null
}

export type TopPageMetric = {
  pageTitle: string
  url: string | null
  views: number
  activeUsers: number
  events: number
  bounceRate: number
}

export type NotFoundWarning = {
  pageTitle: string
  url: string | null
  views: number
  bounceRate: number
}

export type FixFirstPage = {
  pageTitle: string
  url: string | null
  views: number
  bounceRate: number
}

export type PagesToActOn = {
  largestEntryPoint: PageViewsSummary | null
  fixFirst: FixFirstPage | null
}

// Chart points follow the selected range: one per day, week or month
// depending on its length. `period` is 'YYYY-MM-DD' for a day or a week's
// first day, 'YYYY-MM' for a month.
export type ChartGranularity = 'day' | 'week' | 'month'

export type UserGrowth = {
  granularity: ChartGranularity
  points: Array<{ period: string; activeUsers: number; newUsers: number }>
}

export type ChannelGrowth = {
  granularity: ChartGranularity
  channels: string[]
  points: Array<{ period: string; [channel: string]: number | string }>
}

export type ContactFormMetrics = {
  range: MetricsDateRange
  form: { id: string; name: string } | null
  totalSubmissions: number
  uniqueContacts: number
  byMonth: Array<{ month: string; submissions: number }>
  /** Submissions per chart bucket, matching `granularity`. */
  byPeriod: Array<{ period: string; submissions: number }>
  granularity: ChartGranularity
  recentSubmissions: Array<{
    id: string
    submittedAt: string
    pageUrl: string | null
    email: string | null
  }>
  unavailableReason: string | null
}

export type CityTraffic = {
  city: string
  region: string
  country: string
  activeUsers: number
  sessions: number
  engagementRate: number
  topSource: string | null
  /** 'dataCentre' or 'noEngagement' when the traffic looks like crawlers. */
  likelyBot: 'dataCentre' | 'noEngagement' | null
  /** In Orange County or Clark County. */
  inServiceArea: boolean
}

export type BlogPost = {
  path: string
  title: string
  url: string | null
  views: number
  readers: number
  /** Average engagement time per reader, in seconds. */
  avgEngagementSeconds: number
  /** Sessions that started on the post. */
  entrances: number
  /** First day GA4 recorded a view ('YYYY-MM-DD'): roughly its publish date. */
  firstViewed: string | null
}

export type WebsiteMetrics = {
  range: MetricsDateRange
  /** Blog posts read in the range, busiest first; null when the report couldn't be read. */
  blogs: BlogPost[] | null
  /** Null when the city report couldn't be read. */
  usersByCity: CityTraffic[] | null
  summary: WebsiteSummary
  topPages: TopPageMetric[]
  notFoundWarning: NotFoundWarning | null
  pagesToActOn: PagesToActOn
  growth: UserGrowth
  channelGrowth: ChannelGrowth
  contactForm: ContactFormMetrics
}

export type WebsiteMetricsResponse = {
  provider: 'google-analytics'
  metrics: WebsiteMetrics
}

export type DateRange = {
  from?: string
  to?: string
}

// Get web metrics from API
export async function getWebsiteMetrics(
  idToken: string,
  projectId: string,
  range: DateRange = {},
): Promise<WebsiteMetricsResponse> {
  const params = new URLSearchParams({ provider: 'google-analytics' })
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)

  return apiFetch<WebsiteMetricsResponse>(
    `/api/projects/${projectId}/metrics?${params.toString()}`,
    idToken,
  )
}

// Connect Google Analytics to the project
export async function connectGoogleAnalytics(idToken: string, propertyId: string) {
  return apiFetch<{ integration: unknown }>(
    '/api/integrations/google-analytics/connect',
    idToken,
    {
      method: 'POST',
      body: JSON.stringify({ propertyId }),
    },
  )
}

export type SocialContact = {
  id: string
  name: string
  email: string | null
  network: string
  createdAt: string | null
  lifecycleStage: string | null
}

export type NetworkBreakdown = {
  network: string
  count: number
}

export type LifecycleBreakdown = {
  stage: string
  count: number
}

export type SocialSummary = {
  totalSocialContacts: number
  byNetwork: NetworkBreakdown[]
  byLifecycleStage: LifecycleBreakdown[]
}

export type SocialMetrics = {
  range: MetricsDateRange
  summary: SocialSummary
  contacts: SocialContact[]
  truncated: boolean
}

export type SocialMetricsResponse = {
  provider: 'hubspot'
  metrics: SocialMetrics
}

// Get social (HubSpot) metrics from API
export async function getSocialMetrics(
  idToken: string,
  projectId: string,
  range: DateRange = {},
): Promise<SocialMetricsResponse> {
  const params = new URLSearchParams({ provider: 'hubspot' })
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)

  return apiFetch<SocialMetricsResponse>(
    `/api/projects/${projectId}/metrics?${params.toString()}`,
    idToken,
  )
}

export type CampaignInventoryRow = {
  campaignId: string
  campaignName: string
  channelType: string
  impressions: number
  clicks: number
  cost: number
  conversions: number
  costPerClick: number | null
  sessions: number | null
}

export type SearchTermRow = {
  searchTerm: string
  spend: number
  clicks: number
  costPerClick: number | null
  negativeCandidate: boolean
}

export type AdvertisingInsights = {
  range: MetricsDateRange
  /** Totals across campaigns, from the BigQuery export only. */
  topStats: {
    spend: number
    clicks: number
    impressions: number
    costPerClick: number | null
    clickThroughRate: number | null
  }
  staleNotice: string | null
  /** Spend, clicks and impressions per day, oldest first. */
  dailySpend: { date: string; cost: number; clicks: number; impressions: number }[]
  /** First and last day the BigQuery export holds. */
  coverage: { from: string; to: string } | null
  /** Spend for the chart: by day/week/month inside the export, by month (with entered totals) before it. */
  spendSeries: {
    granularity: ChartGranularity
    points: Array<{
      period: string
      cost: number | null
      clicks: number | null
      impressions: number | null
      source: 'export' | 'entered' | 'partial' | 'missing'
    }>
    monthlyFallbackBefore: string | null
  }
  /** Every campaign that ran (had impressions or spend) in the range, by spend. */
  campaigns: CampaignInventoryRow[]
  campaignInventory: { rows: CampaignInventoryRow[]; total: CampaignInventoryRow }
  searchTerms: SearchTermRow[]
}

// Get the Advertising page's cross-system insights (Google Ads + HubSpot +
// GA4) from the API
export async function getAdvertisingInsights(
  idToken: string,
  projectId: string,
  range: DateRange = {},
): Promise<{ insights: AdvertisingInsights }> {
  const params = new URLSearchParams()
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)

  const query = params.toString()
  return apiFetch<{ insights: AdvertisingInsights }>(
    `/api/projects/${projectId}/advertising${query ? `?${query}` : ''}`,
    idToken,
  )
}

export type SyncStatus = {
  provider: string
  connected: boolean
  lastSyncedAt: string | null
  lastSyncResult: unknown
}

// Get the last-synced status for a connected integration
// (GET /api/integrations/:provider/sync-status).
export async function getSyncStatus(idToken: string, provider: string): Promise<SyncStatus> {
  return apiFetch<SyncStatus>(`/api/integrations/${provider}/sync-status`, idToken)
}
