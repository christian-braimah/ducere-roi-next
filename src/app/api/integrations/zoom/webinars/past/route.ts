import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as zoomService from '@/lib/server/zoom/zoom.service'

// GET /api/integrations/zoom/webinars/past?from=&to= — webinars that have
// ended on the Zoom account (all hosts), from Zoom's Dashboard. from/to are
// YYYY-MM-DD; defaults to the last six months (all Zoom keeps).
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)

  const { searchParams } = new URL(request.url)
  const result = await zoomService.listPastWebinars({
    from: searchParams.get('from') || undefined,
    to: searchParams.get('to') || undefined,
  })
  return NextResponse.json(result)
})
