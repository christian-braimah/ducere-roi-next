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
// every GET /metrics request. Checks the property in GA4_PROPERTY_ID and
// records the result on the workspace's integrations doc.
export const POST = withApi(async (request: NextRequest) => {
  await requireAuth(request)

  const propertyId = googleAnalyticsService.gaPropertyId()
  if (!propertyId) throw new AppError(400, googleAnalyticsService.GA_NOT_SET_UP)

  const result = await googleAnalyticsService.sync(propertyId)
  await integrationsRepo.setIntegration('googleAnalytics', {
    ...(await integrationsRepo.getIntegration('googleAnalytics')),
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
