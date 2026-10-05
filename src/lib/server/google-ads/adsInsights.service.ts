// Cross-system aggregator for the Advertising page: joins Google Ads spend
// (BigQuery) with HubSpot qualified-lead counts and GA4 sessions, per
// campaign, to power the reconciliation view the Figma design specifies —
// HubSpot CRM is treated as the "governing source" of real lead quality,
// since Ads' own self-reported conversions can overcount (form-starts,
// calls, etc. that never became a real qualified lead).
//
// HubSpot and GA4 inputs degrade gracefully rather than failing the whole
// page: if either isn't configured/connected, its numbers just come back as
// null/zero and a note is added to `staleNotice`. Google Ads itself is not
// optional here — getAdvertisingInsights() is the one entry point for this
// page, and it requires GOOGLE_ADS_BIGQUERY_DATASET_ID to be set.
import { AppError } from '../AppError'
import * as integrationsRepo from '../firestore/integrations.repo'
import * as googleAdsService from './googleAds.service'
import * as hubspotService from '../hubspot/hubspot.service'
import * as googleAnalyticsService from '../google-analytics/googleAnalytics.service'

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
  range: { from: string; to: string }
  topStats: {
    costPerQualifiedLead: number | null
    qualifiedLeads: number
    displayWaste: number
    governingSource: string
  }
  staleNotice: string | null
  /** Spend and clicks per day in the range, for the spend-by-day chart. */
  dailySpend: googleAdsService.DailySpend[]
  /** First and last day the BigQuery export holds; spend outside them is unknown. */
  coverage: { from: string; to: string } | null
  topCampaigns: CampaignInventoryRow[]
  campaignInventory: { rows: CampaignInventoryRow[]; total: CampaignInventoryRow }
  conversionReconciliation: {
    rows: ReconciliationRow[]
    total: { adsConversions: number; crmQualifiedLeads: number; variance: number }
  }
  searchTerms: SearchTermRow[]
}

export async function getAdvertisingInsights(
  uid: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<AdvertisingInsights> {
  if (!googleAdsService.isConfigured()) {
    throw new AppError(400, 'Google Ads is not configured (missing GOOGLE_ADS_BIGQUERY_DATASET_ID).')
  }

  const { datasetId, campaignStatsTable, campaignTable, searchQueryTable } = await googleAdsService.getDiscoveredTables()

  const [{ range, campaigns }, { searchTerms: rawSearchTerms }, dailySpend, coverage] = await Promise.all([
    googleAdsService.getCampaignStats(datasetId, campaignStatsTable, campaignTable, { from, to }),
    googleAdsService.getSearchTerms(datasetId, searchQueryTable, { from, to }),
    googleAdsService.getDailySpend(datasetId, campaignStatsTable, { from, to }),
    googleAdsService.getSpendCoverage().catch(() => null),
  ])

  const staleNoticeParts: string[] = []

  const leadsByCampaign = new Map<string, { newContacts: number; qualifiedLeads: number }>()
  if (hubspotService.isConfigured()) {
    const { byCampaign } = await hubspotService.getQualifiedLeadsByCampaign({ from: range.from, to: range.to })
    for (const stat of byCampaign) {
      leadsByCampaign.set(normalize(stat.campaignKey), stat)
    }
  } else {
    staleNoticeParts.push('HubSpot is not configured — qualified lead counts are unavailable.')
  }

  const sessionsByCampaign = new Map<string, number>()
  const gaIntegration = await integrationsRepo.getIntegration(uid, 'googleAnalytics')
  if (gaIntegration?.connected && gaIntegration.propertyId) {
    const { byCampaign } = await googleAnalyticsService.getSessionsByCampaign(gaIntegration.propertyId as string, {
      startDate: range.from,
      endDate: range.to,
    })
    for (const stat of byCampaign) {
      sessionsByCampaign.set(normalize(stat.campaignName), stat.sessions)
    }
  } else {
    staleNoticeParts.push('Google Analytics is not connected — session counts are unavailable.')
  }

  const inventoryRows: CampaignInventoryRow[] = campaigns.map((campaign) => {
    const key = normalize(campaign.campaignName)
    const leadStat = leadsByCampaign.get(key)
    const qualifiedLeads = leadStat?.qualifiedLeads || 0

    return {
      campaignId: campaign.campaignId,
      campaignName: campaign.campaignName,
      channelType: campaign.channelType,
      impressions: campaign.impressions,
      clicks: campaign.clicks,
      cost: campaign.cost,
      sessions: sessionsByCampaign.has(key) ? (sessionsByCampaign.get(key) as number) : null,
      newContacts: leadStat?.newContacts || 0,
      qualifiedLeads,
      costPerLead: qualifiedLeads > 0 ? campaign.cost / qualifiedLeads : null,
    }
  })

  const total = inventoryRows.reduce(
    (acc, row) => ({
      campaignId: 'total',
      campaignName: 'Total',
      channelType: '',
      impressions: acc.impressions + row.impressions,
      clicks: acc.clicks + row.clicks,
      cost: acc.cost + row.cost,
      sessions: row.sessions === null && acc.sessions === null ? null : (acc.sessions || 0) + (row.sessions || 0),
      newContacts: acc.newContacts + row.newContacts,
      qualifiedLeads: acc.qualifiedLeads + row.qualifiedLeads,
      costPerLead: null,
    }),
    {
      campaignId: 'total',
      campaignName: 'Total',
      channelType: '',
      impressions: 0,
      clicks: 0,
      cost: 0,
      sessions: null as number | null,
      newContacts: 0,
      qualifiedLeads: 0,
      costPerLead: null as number | null,
    },
  )
  total.costPerLead = total.qualifiedLeads > 0 ? total.cost / total.qualifiedLeads : null

  const costPerQualifiedLead = total.qualifiedLeads > 0 ? total.cost / total.qualifiedLeads : null

  // Spend on Display-network campaigns that produced zero qualified leads —
  // "wasted" in the sense that it drove no CRM-verified outcome, whatever
  // Ads' own conversion tracking might claim for it.
  const displayWaste = inventoryRows
    .filter((row) => row.channelType === 'DISPLAY' && row.qualifiedLeads === 0)
    .reduce((sum, row) => sum + row.cost, 0)

  const reconciliationRows: ReconciliationRow[] = campaigns.map((campaign) => {
    const leadStat = leadsByCampaign.get(normalize(campaign.campaignName))
    const crmQualifiedLeads = leadStat?.qualifiedLeads || 0
    return {
      campaignId: campaign.campaignId,
      campaignName: campaign.campaignName,
      adsConversions: campaign.conversions,
      crmQualifiedLeads,
      variance: campaign.conversions - crmQualifiedLeads,
    }
  })

  const reconciliationTotal = reconciliationRows.reduce(
    (acc, row) => ({
      adsConversions: acc.adsConversions + row.adsConversions,
      crmQualifiedLeads: acc.crmQualifiedLeads + row.crmQualifiedLeads,
      variance: acc.variance + row.variance,
    }),
    { adsConversions: 0, crmQualifiedLeads: 0, variance: 0 },
  )

  const topCampaigns = [...inventoryRows]
    .sort((a, b) => b.qualifiedLeads - a.qualifiedLeads || b.cost - a.cost)
    .slice(0, 3)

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
      costPerQualifiedLead,
      qualifiedLeads: total.qualifiedLeads,
      displayWaste,
      governingSource: 'HubSpot CRM',
    },
    staleNotice: staleNoticeParts.length > 0 ? staleNoticeParts.join(' ') : null,
    dailySpend,
    coverage,
    topCampaigns,
    campaignInventory: { rows: inventoryRows, total },
    conversionReconciliation: { rows: reconciliationRows, total: reconciliationTotal },
    searchTerms,
  }
}
