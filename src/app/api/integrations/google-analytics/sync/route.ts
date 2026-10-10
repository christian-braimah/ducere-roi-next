import { NextResponse, type NextRequest } from 'next/server'
import { getGaPropertyId } from '@/lib/server/google-analytics/gaProperty'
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

  // The workspace's shared property, or the person's own (gaProperty.ts).
  const propertyId = await getGaPropertyId(uid)
  if (!propertyId) {
    throw new AppError(400, 'Google Analytics is not connected yet')
  }

  const result = await googleAnalyticsService.sync(uid, propertyId)
  const integration = await integrationsRepo.getIntegration(uid, 'googleAnalytics')
  await integrationsRepo.setIntegration(uid, 'googleAnalytics', {
    ...(integration ?? {}),
    connected: true,
    propertyId,
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
