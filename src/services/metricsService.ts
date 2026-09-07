import { apiFetch } from './apiClient'

export type MetricsDateRange = {
  from: string
  to: string
}

export type PageViewsSummary = {
  pageTitle: string
  views: number
}

export type WebsiteSummary = {
  activeUsers: number
  newUsers: number
  avgEngagementSeconds: number
  eventCount: number
  topPage: PageViewsSummary
}

export type TopPageMetric = {
  pageTitle: string
  views: number
  activeUsers: number
  events: number
  bounceRate: number
}

export type NotFoundWarning = {
  pageTitle: string
  views: number
  bounceRate: number
}

export type FixFirstPage = {
  pageTitle: string
  views: number
  bounceRate: number
}

export type PagesToActOn = {
  largestEntryPoint: PageViewsSummary
  fixFirst: FixFirstPage | null
}

export type WebsiteMetrics = {
  range: MetricsDateRange
  summary: WebsiteSummary
  topPages: TopPageMetric[]
  notFoundWarning: NotFoundWarning | null
  pagesToActOn: PagesToActOn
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
  email: string
  network: string
  createdAt: string
  lifecycleStage: string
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

// Connect Google Ads (via a BigQuery dataset) to the project
export async function connectGoogleAds(idToken: string, datasetId: string) {
  return apiFetch<{ integration: unknown }>(
    '/api/integrations/google-ads/connect',
    idToken,
    {
      method: 'POST',
      body: JSON.stringify({ datasetId }),
    },
  )
}

export type CampaignInventoryRow = {
  campaignId: string
  campaignName: string
  channelType: string
  impressions: number
  clicks: number
  cost: number
  sessions: number | null
  newContacts: number
  qualifiedLeads: number
  costPerLead: number | null
}

export type ReconciliationRow = {
  campaignId: string
  campaignName: string
  adsConversions: number
  crmQualifiedLeads: number
  variance: number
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
  topStats: {
    costPerQualifiedLead: number | null
    qualifiedLeads: number
    displayWaste: number
    governingSource: string
  }
  staleNotice: string | null
  topCampaigns: CampaignInventoryRow[]
  campaignInventory: { rows: CampaignInventoryRow[]; total: CampaignInventoryRow }
  conversionReconciliation: {
    rows: ReconciliationRow[]
    total: { adsConversions: number; crmQualifiedLeads: number; variance: number }
  }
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
