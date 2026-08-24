import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

// DELETE /api/integrations/hubspot
export const DELETE = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  await hubspotService.disconnect(uid)
  return new NextResponse(null, { status: 204 })
})
