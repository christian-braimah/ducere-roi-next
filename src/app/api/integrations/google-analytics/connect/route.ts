import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'

// GA4 has no OAuth/API-key to validate a shape for — just the propertyId the
// user copies out of Google Analytics Admin after granting our service
// account Viewer access there.
const connectGoogleAnalyticsSchema = z.object({
  propertyId: z.string().min(1),
})

// POST /api/integrations/google-analytics/connect
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const parsed = connectGoogleAnalyticsSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, 'propertyId is required')
  }

  const integration = await googleAnalyticsService.connect(uid, parsed.data.propertyId)
  return NextResponse.json({ integration }, { status: 201 })
})
