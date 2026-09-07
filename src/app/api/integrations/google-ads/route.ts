import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'

// DELETE /api/integrations/google-ads
export const DELETE = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  await googleAdsService.disconnect(uid)
  return new NextResponse(null, { status: 204 })
})
