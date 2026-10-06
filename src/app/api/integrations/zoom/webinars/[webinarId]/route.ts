import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as zoomService from '@/lib/server/zoom/zoom.service'

type Context = { params: Promise<{ webinarId: string }> }

// GET /api/integrations/zoom/webinars/:webinarId — a single Zoom webinar's
// details.
export const GET = withApi<Context>(async (request, { params }) => {
  await requireAuth(request)
  const { webinarId } = await params

  const result = await zoomService.getWebinar(webinarId)
  return NextResponse.json(result)
})
