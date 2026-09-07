import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// POST /api/integrations/google-ads/sync — unlike HubSpot/LinkedIn's stub
// sync, this is a real freshness/health check: Google Ads data is synced
// into BigQuery on Google's own transfer schedule, not copied into
// costs/returns by this route — campaign/search-term data is instead
// queried live on every GET /advertising request.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const integration = await integrationsRepo.getIntegration(uid, 'googleAds')
  if (!integration || !integration.connected) {
    throw new AppError(400, 'Google Ads is not connected yet')
  }

  const result = await googleAdsService.sync(uid, integration.datasetId as string)
  await integrationsRepo.setIntegration(uid, 'googleAds', {
    ...integration,
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
