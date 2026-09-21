import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// POST /api/integrations/google-ads/sync — re-runs BigQuery table discovery
// against the configured dataset (GOOGLE_ADS_BIGQUERY_DATASET_ID) and
// refreshes the in-memory cache googleAds.service.ts keeps; not a data-copy
// step, since campaign/search-term data is queried live on every
// GET /advertising request. Records the result on integrations/{uid} (same
// as hubspot/sync) purely so GET /:provider/sync-status has a
// lastSyncedAt/lastSyncResult to report against — Google Ads itself has no
// per-user connection state to write there.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const result = await googleAdsService.sync()
  await integrationsRepo.setIntegration(uid, 'googleAds', {
    ...(await integrationsRepo.getIntegration(uid, 'googleAds')),
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
