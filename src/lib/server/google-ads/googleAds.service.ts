// Google Ads validate + live BigQuery report queries — calls into
// ./client.ts.
//
// Auth model reminder: like HubSpot, there is no per-user credential to
// store for Google Ads. This app talks to exactly one BigQuery dataset (the
// output of Google's own BigQuery Data Transfer Service for Google Ads, set
// up once outside this app — no OAuth, no developer token), named by the
// GOOGLE_ADS_BIGQUERY_DATASET_ID env var, not a value collected through the
// UI. See hubspot/client.ts for the identical "single account-wide
// credential, set at deploy time" rationale.
//
// Table naming/schema below was verified against a real BigQuery Data
// Transfer Service dataset (not just Google's docs) — see the git history
// on this file for what changed and why if this ever needs revisiting.
import { AppError } from '../AppError'
import { coverageOf, partialCoverageNote, type Coverage } from './coverage'
import { getEnv } from '../env'
import bigQueryClient, { getBigQueryProjectId } from './client'

export function isConfigured(): boolean {
  return Boolean(getEnv().googleAdsBigQueryDatasetId)
}

type DiscoveredTables = {
  datasetId: string
  customerId: string
  campaignStatsTable: string
  campaignTable: string
  searchQueryTable: string | null
}

// BigQuery Data Transfer Service for Google Ads writes each report as a
// *pair* of relations sharing one name: `ads_<Report>_<customerId>` (a VIEW
// exposing a `_DATA_DATE` column, safe to filter on directly) and
// `p_ads_<Report>_<customerId>` (the physical table backing it, partitioned
// by `_PARTITIONTIME` instead — no `_DATA_DATE`). Every query in this file
// deliberately targets the `ads_` view, never `p_ads_`, since the `WHERE
// _DATA_DATE BETWEEN ...` filter below only works against the view. A naive
// substring match on report name (e.g. "CampaignBasicStats") would match
// both and non-deterministically pick either — matching the exact
// `ads_<Report>_<customerId>` pattern avoids that.
function findReportTable(tableNames: Set<string>, report: string, customerId: string): string | null {
  const name = `ads_${report}_${customerId}`
  return tableNames.has(name) ? name : null
}

// Scans the dataset's own schema rather than assuming fixed table names,
// since the exact naming (prefix, versioning) depends on how BigQuery Data
// Transfer Service was set up and isn't something this code can know in
// advance. Customer ID is recovered from whichever table name actually
// matches `ads_CampaignBasicStats_<digits>` — there's no separate "customer
// ID" column to query for it.
async function discoverTables(datasetId: string): Promise<DiscoveredTables> {
  const projectId = getBigQueryProjectId()
  let rows: Array<{ table_name: string }>

  try {
    ;[rows] = await bigQueryClient.query({
      query: `SELECT table_name FROM \`${projectId}.${datasetId}\`.INFORMATION_SCHEMA.TABLES`,
    })
  } catch {
    // Swallow the raw BigQuery error for the same reason
    // googleAnalytics.service.ts's validateConnection() does: it varies a
    // lot (permission denied, unknown dataset, etc.) and can leak internal
    // details, so a single actionable 500 is reported instead — this is a
    // deploy-time misconfiguration, not a client error, since the dataset
    // ID isn't user input anymore.
    throw new AppError(
      500,
      'Could not access the configured Google Ads BigQuery dataset. Check GOOGLE_ADS_BIGQUERY_DATASET_ID/GOOGLE_ADS_BIGQUERY_PROJECT_ID and that the service account has been granted BigQuery Data Viewer + BigQuery Job User on that project.',
    )
  }

  const tableNames = new Set(rows.map((row) => row.table_name))

  const campaignStatsMatch = [...tableNames].find((name) => /^ads_CampaignBasicStats_(\d+)$/.test(name))
  const customerId = campaignStatsMatch?.match(/^ads_CampaignBasicStats_(\d+)$/)?.[1]

  if (!campaignStatsMatch || !customerId) {
    throw new AppError(
      500,
      'No Google Ads campaign stats view (ads_CampaignBasicStats_<customerId>) found in the configured BigQuery dataset. Make sure BigQuery Data Transfer Service for Google Ads has completed at least one sync on it.',
    )
  }

  // The Campaign dimension table (name, channel type, status) — required to
  // resolve campaignName/channelType, since CampaignBasicStats itself only
  // carries campaign_id plus metrics, no descriptive fields.
  const campaignTable = findReportTable(tableNames, 'Campaign', customerId)
  if (!campaignTable) {
    throw new AppError(
      500,
      `No Google Ads campaign dimension table (ads_Campaign_${customerId}) found alongside the stats table.`,
    )
  }

  // Search Query report may not exist yet on an account with no search
  // campaigns — treated as optional, not a failure.
  const searchQueryTable = findReportTable(tableNames, 'SearchQueryStats', customerId)

  return { datasetId, customerId, campaignStatsTable: campaignStatsMatch, campaignTable, searchQueryTable }
}

// Table discovery is a BigQuery query in its own right, and the dataset
// never changes at runtime (it's one fixed env var), so the result is
// cached in memory for the life of the server instance rather than
// rediscovered on every /advertising request. POST /sync forces a refresh —
// useful if the transfer's schema changes (e.g. a Search Query table
// appears later) without needing a redeploy.
let cachedTables: DiscoveredTables | null = null

export async function getDiscoveredTables(): Promise<DiscoveredTables> {
  if (!isConfigured()) {
    throw new AppError(
      400,
      'Google Ads is not configured (missing GOOGLE_ADS_BIGQUERY_DATASET_ID).',
    )
  }
  if (!cachedTables) {
    cachedTables = await discoverTables(getEnv().googleAdsBigQueryDatasetId)
  }
  return cachedTables
}

// Re-runs table discovery against the configured dataset and refreshes the
// cache — a freshness/health check, not a data-copy step, same rationale as
// googleAnalytics.service.ts's sync(): BigQuery data freshness is Google's
// own transfer schedule, and campaign/search-term data is queried live on
// every request.
export async function sync() {
  if (!isConfigured()) {
    throw new AppError(400, 'Google Ads is not configured (missing GOOGLE_ADS_BIGQUERY_DATASET_ID).')
  }
  cachedTables = await discoverTables(getEnv().googleAdsBigQueryDatasetId)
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
// aggregated across whatever daily rows the transfer wrote. Joined against
// the Campaign dimension table for campaignName/channelType, since
// CampaignBasicStats carries only campaign_id + metrics.
//
// `metrics_cost_micros` is Google Ads' spend in micros (1,000,000 = $1),
// same unit assumed originally — everything else here (column names, the
// need for the join) was corrected against a real dataset; see this file's
// header comment.
//
// The @from/@to params are passed as plain 'YYYY-MM-DD' strings with NO
// explicit `types: {from: 'DATE', ...}` — verified against a real dataset
// that adding explicit DATE typing here silently breaks the
// `_DATA_DATE BETWEEN` comparison (query succeeds but always returns zero
// rows, no error), while the same string with inferred typing works
// correctly. Do not "fix" this by adding types back without re-verifying
// against real data.
export async function getCampaignStats(
  datasetId: string,
  campaignStatsTable: string,
  campaignTable: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<{ range: { from: string; to: string }; campaigns: CampaignStat[] }> {
  const range = defaultRange(from, to)
  const projectId = getBigQueryProjectId()

  const [rows] = await bigQueryClient.query({
    query: `
      SELECT
        stats.campaign_id AS campaignId,
        ANY_VALUE(campaign.campaign_name) AS campaignName,
        ANY_VALUE(campaign.campaign_advertising_channel_type) AS channelType,
        SUM(stats.metrics_impressions) AS impressions,
        SUM(stats.metrics_clicks) AS clicks,
        SUM(stats.metrics_cost_micros) / 1000000 AS cost,
        SUM(stats.metrics_conversions) AS conversions
      FROM \`${projectId}.${datasetId}\`.${campaignStatsTable} AS stats
      -- The Campaign table holds a copy of every campaign for each day the
      -- transfer has run, so join only the latest one. Joining all of them
      -- repeats each stats row once per day of history, multiplying spend,
      -- clicks and conversions (it read 15x high after 15 days of data).
      LEFT JOIN (
        SELECT campaign_id, campaign_name, campaign_advertising_channel_type
        FROM \`${projectId}.${datasetId}\`.${campaignTable}
        WHERE TRUE
        QUALIFY ROW_NUMBER() OVER (PARTITION BY campaign_id ORDER BY _DATA_DATE DESC) = 1
      ) AS campaign
        ON stats.campaign_id = campaign.campaign_id
      WHERE stats._DATA_DATE BETWEEN @from AND @to
      GROUP BY stats.campaign_id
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
// empty array (not an error) when the account has no Search Query Stats
// table/view yet (e.g. a Display-only account) — same "gracefully missing"
// treatment as GA4 sessions when GA4 isn't connected.
export async function getSearchTerms(
  datasetId: string,
  searchQueryTable: string | null,
  { from, to }: { from?: string; to?: string } = {},
): Promise<{ range: { from: string; to: string }; searchTerms: SearchTermStat[] }> {
  const range = defaultRange(from, to)
  if (!searchQueryTable) {
    return { range, searchTerms: [] }
  }

  const projectId = getBigQueryProjectId()

  const [rows] = await bigQueryClient.query({
    query: `
      SELECT
        search_term_view_search_term AS searchTerm,
        SUM(metrics_clicks) AS clicks,
        SUM(metrics_cost_micros) / 1000000 AS cost,
        SUM(metrics_conversions) AS conversions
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

export type DailySpend = { date: string; cost: number; clicks: number; impressions: number }

// Spend, clicks and impressions per day across all campaigns, so the Advertising page
// can show when the money went out. Stats rows are one per campaign per
// day; no campaign join needed.
export async function getDailySpend(
  datasetId: string,
  campaignStatsTable: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<DailySpend[]> {
  const range = defaultRange(from, to)
  const projectId = getBigQueryProjectId()
  const [rows] = await bigQueryClient.query({
    query: `
      SELECT
        FORMAT_DATE('%Y-%m-%d', _DATA_DATE) AS date,
        SUM(metrics_cost_micros) / 1000000 AS cost,
        SUM(metrics_clicks) AS clicks,
        SUM(metrics_impressions) AS impressions
      FROM \`${projectId}.${datasetId}\`.${campaignStatsTable}
      WHERE _DATA_DATE BETWEEN @from AND @to
      GROUP BY date
      ORDER BY date
    `,
    params: { from: range.from, to: range.to },
  })
  return rows.map((row: Record<string, unknown>) => ({
    date: String(row.date),
    cost: Number(row.cost) || 0,
    clicks: Number(row.clicks) || 0,
    impressions: Number(row.impressions) || 0,
  }))
}

// First and last day the export holds, cached for an hour (the transfer
// adds one day a day). Null when the dataset has no stats rows yet.
let cachedCoverage: { at: number; value: Coverage | null } | null = null
const COVERAGE_TTL_MS = 60 * 60 * 1000

export async function getSpendCoverage(): Promise<Coverage | null> {
  if (cachedCoverage && Date.now() - cachedCoverage.at < COVERAGE_TTL_MS) return cachedCoverage.value
  const { datasetId, campaignStatsTable } = await getDiscoveredTables()
  const projectId = getBigQueryProjectId()
  const [rows] = await bigQueryClient.query({
    query: `
      SELECT
        FORMAT_DATE('%Y-%m-%d', MIN(_DATA_DATE)) AS first_day,
        FORMAT_DATE('%Y-%m-%d', MAX(_DATA_DATE)) AS last_day
      FROM \`${projectId}.${datasetId}\`.${campaignStatsTable}
    `,
  })
  const row = rows[0] as { first_day: string | null; last_day: string | null } | undefined
  const value = row?.first_day && row.last_day ? { from: row.first_day, to: row.last_day } : null
  cachedCoverage = { at: Date.now(), value }
  return value
}

// Total Google Ads spend for a range from the BigQuery transfer, replacing
// the old hand-typed "Google Ads spend" on the Overview's monthly inputs.
// `amount` is null when Google Ads isn't configured or the export has no
// data for the range at all, so callers fall back to a manually entered
// figure. `note` says when the export only covers part of the range.
export async function getSpendForRange(range: { from: string; to: string }): Promise<{ amount: number | null; note: string | null }> {
  if (!isConfigured()) return { amount: null, note: null }
  const coverage = await getSpendCoverage()
  const covered = coverageOf(range, coverage)
  if (covered === 'none') return { amount: null, note: null }
  const { datasetId, campaignStatsTable, campaignTable } = await getDiscoveredTables()
  const { campaigns } = await getCampaignStats(datasetId, campaignStatsTable, campaignTable, range)
  return {
    amount: campaigns.reduce((sum, campaign) => sum + campaign.cost, 0),
    note: covered === 'part' && coverage ? partialCoverageNote(coverage) : null,
  }
}
