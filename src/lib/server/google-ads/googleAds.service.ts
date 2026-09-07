// Google Ads connect/validate + live BigQuery report queries — calls into
// ./client.ts.
//
// Auth model reminder: like GA4, there is no per-user OAuth/API-key
// credential to store for Google Ads. Ad data itself is synced into
// BigQuery by Google's own BigQuery Data Transfer Service (set up once,
// outside this app, via a one-time OAuth consent in the BigQuery console —
// no Google Ads API developer token involved). This app only needs to know
// *which BigQuery dataset* to query, so the only thing persisted per-user
// is a datasetId, mirroring how GA4 persists a propertyId.
import { AppError } from '../AppError'
import { getEnv } from '../env'
import * as integrationsRepo from '../firestore/integrations.repo'
import bigQueryClient from './client'

const PROVIDER = 'googleAds'

type DiscoveredTables = {
  customerId: string
  campaignStatsTable: string
  searchQueryTable: string | null
}

function findTable(tableNames: string[], keyword: string): string | null {
  const match = tableNames.find((name) => name.toLowerCase().includes(keyword.toLowerCase()))
  return match || null
}

// BigQuery Data Transfer Service names every Google Ads table/view with the
// linked account's customer ID as a trailing suffix (e.g.
// "..._CampaignBasicStats_1234567890") — there's no separate "customer ID"
// field to query, so it's extracted from a table name we already found.
function extractCustomerId(tableName: string): string | null {
  const match = tableName.match(/_(\d+)$/)
  return match ? match[1] : null
}

// Scans the dataset's own schema rather than assuming fixed table names,
// since the exact naming (prefix, versioning) isn't something we can know
// in advance — it depends on the user's own BigQuery Data Transfer Service
// setup, which doesn't exist yet at the time this code is being written.
async function discoverTables(datasetId: string): Promise<DiscoveredTables> {
  const projectId = getEnv().firebaseProjectId
  let rows: Array<{ table_name: string }>

  try {
    ;[rows] = await bigQueryClient.query({
      query: `SELECT table_name FROM \`${projectId}.${datasetId}\`.INFORMATION_SCHEMA.TABLES`,
    })
  } catch {
    // Swallow the raw BigQuery error for the same reason
    // googleAnalytics.service.ts's validateConnection() does: it varies a
    // lot (permission denied, unknown dataset, etc.) and can leak internal
    // details, so a single actionable 400 is reported instead.
    throw new AppError(
      400,
      'Could not access this BigQuery dataset. Make sure the dataset ID is correct and the service account has been granted BigQuery Data Viewer access to it.',
    )
  }

  const tableNames = rows.map((row) => row.table_name)
  const campaignStatsTable = findTable(tableNames, 'CampaignBasicStats')

  if (!campaignStatsTable) {
    throw new AppError(
      400,
      'No Google Ads campaign stats table found in this dataset. Make sure BigQuery Data Transfer Service for Google Ads is set up on it and has completed at least one sync.',
    )
  }

  const customerId = extractCustomerId(campaignStatsTable)
  if (!customerId) {
    throw new AppError(400, "Could not determine the Google Ads customer ID from this dataset's tables.")
  }

  // Search Query report may not exist yet on an account with no search
  // campaigns — treated as optional, not a connect-time failure.
  const searchQueryTable = findTable(tableNames, 'SearchQueryPerformance') || findTable(tableNames, 'SearchQuery')

  return { customerId, campaignStatsTable, searchQueryTable }
}

// Note: integrations are scoped per-user, so `connect`/`disconnect` need the
// calling uid in addition to the datasetId. One connected dataset per
// login, same shape as googleAnalytics's propertyId field.
export async function connect(uid: string, datasetId: string) {
  const { customerId, campaignStatsTable, searchQueryTable } = await discoverTables(datasetId)

  const metadata = {
    connected: true,
    datasetId,
    customerId,
    campaignStatsTable,
    searchQueryTable,
    connectedAt: new Date().toISOString(),
  }

  return integrationsRepo.setIntegration(uid, PROVIDER, metadata)
}

export async function disconnect(uid: string) {
  await integrationsRepo.removeIntegration(uid, PROVIDER)
}

// "Sync" is a freshness/health check, not a data-copy step, same rationale
// as googleAnalytics.service.ts's sync(): BigQuery data freshness is
// Google's own transfer schedule (not something we sync ourselves), and
// campaign/search-term data is queried live on every request.
export async function sync(uid: string, datasetId: string) {
  await discoverTables(datasetId)
  return { synced: true, checkedAt: new Date().toISOString() }
}

export type CampaignStat = {
  campaignId: string
  campaignName: string
  channelType: string
  impressions: number
  clicks: number
  cost: number
  conversions: number
}

// Formats a JS Date as the ISO calendar date ('YYYY-MM-DD'), matching the
// same helper in googleAnalytics.service.ts / hubspot.service.ts.
function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function defaultRange(from?: string, to?: string) {
  const today = new Date()
  const twentyEightDaysAgo = new Date(today)
  twentyEightDaysAgo.setUTCDate(twentyEightDaysAgo.getUTCDate() - 28)
  return {
    from: from || toIsoDate(twentyEightDaysAgo),
    to: to || toIsoDate(today),
  }
}

// Campaign-level spend/impressions/clicks/conversions for the range,
// aggregated across whatever daily rows the transfer wrote.
//
// Column names below (CampaignId, CampaignName, AdvertisingChannelType,
// Impressions, Clicks, Cost, Conversions, _DATA_DATE) match Google's
// published BigQuery Ads export schema at the time this was written, but
// haven't been verified against a real dataset yet (none existed during
// implementation) — if the real transfer uses different casing/names,
// this query is the one place to fix.
export async function getCampaignStats(
  datasetId: string,
  campaignStatsTable: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<{ range: { from: string; to: string }; campaigns: CampaignStat[] }> {
  const range = defaultRange(from, to)
  const projectId = getEnv().firebaseProjectId

  const [rows] = await bigQueryClient.query({
    query: `
      SELECT
        CampaignId AS campaignId,
        ANY_VALUE(CampaignName) AS campaignName,
        ANY_VALUE(AdvertisingChannelType) AS channelType,
        SUM(Impressions) AS impressions,
        SUM(Clicks) AS clicks,
        SUM(Cost) / 1000000 AS cost,
        SUM(Conversions) AS conversions
      FROM \`${projectId}.${datasetId}\`.${campaignStatsTable}
      WHERE _DATA_DATE BETWEEN @from AND @to
      GROUP BY campaignId
      ORDER BY cost DESC
    `,
    params: { from: range.from, to: range.to },
  })

  const campaigns: CampaignStat[] = rows.map((row: Record<string, unknown>) => ({
    campaignId: String(row.campaignId),
    campaignName: String(row.campaignName ?? row.campaignId),
    channelType: String(row.channelType ?? 'UNKNOWN'),
    impressions: Number(row.impressions) || 0,
    clicks: Number(row.clicks) || 0,
    cost: Number(row.cost) || 0,
    conversions: Number(row.conversions) || 0,
  }))

  return { range, campaigns }
}

export type SearchTermStat = {
  searchTerm: string
  clicks: number
  cost: number
  conversions: number
}

// HubSpot's SEARCH_PAGE_LIMIT-style cap: the Search Terms table only ever
// shows the top N by spend, not every term an account has ever seen.
const SEARCH_TERMS_LIMIT = 50

// Search-term-level spend/clicks/conversions for the range. Returns an
// empty array (not an error) when the account has no Search Query
// Performance table yet (e.g. a Display-only account) — same "gracefully
// missing" treatment as GA4 sessions when GA4 isn't connected.
export async function getSearchTerms(
  datasetId: string,
  searchQueryTable: string | null,
  { from, to }: { from?: string; to?: string } = {},
): Promise<{ range: { from: string; to: string }; searchTerms: SearchTermStat[] }> {
  const range = defaultRange(from, to)
  if (!searchQueryTable) {
    return { range, searchTerms: [] }
  }

  const projectId = getEnv().firebaseProjectId

  const [rows] = await bigQueryClient.query({
    query: `
      SELECT
        Query AS searchTerm,
        SUM(Clicks) AS clicks,
        SUM(Cost) / 1000000 AS cost,
        SUM(Conversions) AS conversions
      FROM \`${projectId}.${datasetId}\`.${searchQueryTable}
      WHERE _DATA_DATE BETWEEN @from AND @to
      GROUP BY searchTerm
      ORDER BY cost DESC
      LIMIT @limit
    `,
    params: { from: range.from, to: range.to, limit: SEARCH_TERMS_LIMIT },
  })

  const searchTerms: SearchTermStat[] = rows.map((row: Record<string, unknown>) => ({
    searchTerm: String(row.searchTerm),
    clicks: Number(row.clicks) || 0,
    cost: Number(row.cost) || 0,
    conversions: Number(row.conversions) || 0,
  }))

  return { range, searchTerms }
}
