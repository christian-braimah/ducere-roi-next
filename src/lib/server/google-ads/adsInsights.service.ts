// Aggregator for the Advertising page: Google Ads spend, clicks and
// campaigns from BigQuery, with GA4 sessions per campaign.
//
// HubSpot lead matching (qualified leads per campaign, cost per qualified
// lead, conversion reconciliation) is left out until HubSpot carries the
// campaign attribution it needs; the page showed zeros for all of it.
//
// GA4 degrades gracefully rather than failing the whole page: if it isn't
// connected, sessions come back null and a note is added to `staleNotice`.
// Google Ads itself is not optional here — getAdvertisingInsights() is the
// one entry point for this page, and it requires
// GOOGLE_ADS_BIGQUERY_DATASET_ID to be set.
import { AppError } from '../AppError'
import * as integrationsRepo from '../firestore/integrations.repo'
import * as googleAdsService from './googleAds.service'
import * as googleAnalyticsService from '../google-analytics/googleAnalytics.service'
import { resolveReportRange } from '../google-analytics/reportRange'

function normalize(name: string): string {
  return name.trim().toLowerCase()
}

// Search term heuristic thresholds for the "Negative Candidate" flag — a
// signal to review, not a verdict (a human still decides whether to
// actually add it as a negative keyword). Deliberately conservative
// starting values; tune once real spend data is visible.
const NEGATIVE_CANDIDATE_MIN_CLICKS = 5
const NEGATIVE_CANDIDATE_MIN_COST = 20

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
  range: { from: string; to: string }
  /** Totals across campaigns, from the BigQuery export only. */
  topStats: {
    spend: number
    clicks: number
    impressions: number
    costPerClick: number | null
    /** Clicks per impression, e.g. 0.065. */
    clickThroughRate: number | null
  }
  staleNotice: string | null
  /** Spend and clicks per day in the range, for the spend chart. */
  dailySpend: googleAdsService.DailySpend[]
  /** First and last day the BigQuery export holds; spend outside them is unknown. */
  coverage: { from: string; to: string } | null
  /** Every campaign that ran (had impressions or spend) in the range, by spend. */
  campaigns: CampaignInventoryRow[]
  campaignInventory: { rows: CampaignInventoryRow[]; total: CampaignInventoryRow }
  searchTerms: SearchTermRow[]
}

export async function getAdvertisingInsights(
  uid: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<AdvertisingInsights> {
  if (!googleAdsService.isConfigured()) {
    throw new AppError(400, 'Google Ads is not configured (missing GOOGLE_ADS_BIGQUERY_DATASET_ID).')
  }

  // The range, worked out up front (the same default BigQuery's queries
  // apply: the caller's dates, else the last 28 days) so GA4's sessions can
  // be read alongside the BigQuery queries rather than after them.
  const requested = resolveReportRange({ startDate: from, endDate: to })
  const [{ datasetId, campaignStatsTable, campaignTable, searchQueryTable }, gaIntegration] = await Promise.all([
    googleAdsService.getDiscoveredTables(),
    integrationsRepo.getIntegration(uid, 'googleAnalytics'),
  ])
  const gaPropertyId = gaIntegration?.connected && gaIntegration.propertyId ? (gaIntegration.propertyId as string) : null

  const [{ range, campaigns }, { searchTerms: rawSearchTerms }, dailySpend, coverage, sessions] = await Promise.all([
    googleAdsService.getCampaignStats(datasetId, campaignStatsTable, campaignTable, requested),
    googleAdsService.getSearchTerms(datasetId, searchQueryTable, requested),
    googleAdsService.getDailySpend(datasetId, campaignStatsTable, requested),
    googleAdsService.getSpendCoverage().catch(() => null),
    gaPropertyId
      ? googleAnalyticsService.getSessionsByCampaign(gaPropertyId, { startDate: requested.from, endDate: requested.to })
      : Promise.resolve(null),
  ])

  const staleNoticeParts: string[] = []

  const sessionsByCampaign = new Map<string, number>()
  if (sessions) {
    for (const stat of sessions.byCampaign) {
      sessionsByCampaign.set(normalize(stat.campaignName), stat.sessions)
    }
  } else {
    staleNoticeParts.push('Google Analytics is not connected — session counts are unavailable.')
  }

  const inventoryRows: CampaignInventoryRow[] = campaigns.map((campaign) => {
    const key = normalize(campaign.campaignName)
    return {
      campaignId: campaign.campaignId,
      campaignName: campaign.campaignName,
      channelType: campaign.channelType,
      impressions: campaign.impressions,
      clicks: campaign.clicks,
      cost: campaign.cost,
      conversions: campaign.conversions,
      costPerClick: campaign.clicks > 0 ? campaign.cost / campaign.clicks : null,
      sessions: sessionsByCampaign.has(key) ? (sessionsByCampaign.get(key) as number) : null,
    }
  })

  const total = inventoryRows.reduce<CampaignInventoryRow>(
    (acc, row) => ({
      ...acc,
      impressions: acc.impressions + row.impressions,
      clicks: acc.clicks + row.clicks,
      cost: acc.cost + row.cost,
      conversions: acc.conversions + row.conversions,
      sessions: row.sessions === null && acc.sessions === null ? null : (acc.sessions || 0) + (row.sessions || 0),
    }),
    {
      campaignId: 'total',
      campaignName: 'Total',
      channelType: '',
      impressions: 0,
      clicks: 0,
      cost: 0,
      conversions: 0,
      costPerClick: null,
      sessions: null,
    },
  )
  total.costPerClick = total.clicks > 0 ? total.cost / total.clicks : null

  // Campaigns that actually ran in the range, biggest spend first.
  const ranInRange = inventoryRows
    .filter((row) => row.impressions > 0 || row.cost > 0)
    .sort((a, b) => b.cost - a.cost)

  const searchTerms: SearchTermRow[] = rawSearchTerms.map((term) => ({
    searchTerm: term.searchTerm,
    spend: term.cost,
    clicks: term.clicks,
    costPerClick: term.clicks > 0 ? term.cost / term.clicks : null,
    negativeCandidate:
      term.clicks >= NEGATIVE_CANDIDATE_MIN_CLICKS &&
      term.cost >= NEGATIVE_CANDIDATE_MIN_COST &&
      term.conversions === 0,
  }))

  return {
    range,
    topStats: {
      spend: total.cost,
      clicks: total.clicks,
      impressions: total.impressions,
      costPerClick: total.costPerClick,
      clickThroughRate: total.impressions > 0 ? total.clicks / total.impressions : null,
    },
    staleNotice: staleNoticeParts.length > 0 ? staleNoticeParts.join(' ') : null,
    dailySpend,
    coverage,
    campaigns: ranInRange,
    campaignInventory: { rows: inventoryRows, total },
    searchTerms,
  }
}
