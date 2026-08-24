import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// POST /api/integrations/google-analytics/sync — unlike HubSpot/LinkedIn's
// stub sync, this is a real freshness/health check: GA4 has no
// campaigns/deals/ad-spend of its own to copy into costs/returns the way
// HubSpot/LinkedIn sync does — website metrics are instead queried live on
// every GET /metrics request.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const integration = await integrationsRepo.getIntegration(uid, 'googleAnalytics')
  if (!integration || !integration.connected) {
    throw new AppError(400, 'Google Analytics is not connected yet')
  }

  const result = await googleAnalyticsService.sync(uid, integration.propertyId as string)
  await integrationsRepo.setIntegration(uid, 'googleAnalytics', {
    ...integration,
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
