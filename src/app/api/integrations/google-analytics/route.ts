import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'

// DELETE /api/integrations/google-analytics
export const DELETE = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  await googleAnalyticsService.disconnect(uid)
  return new NextResponse(null, { status: 204 })
})
