import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as zoomService from '@/lib/server/zoom/zoom.service'

const LIST_TYPES: zoomService.WebinarListType[] = ['scheduled', 'upcoming']

// GET /api/integrations/zoom/webinars?userId=&type= — lists a Zoom host's
// webinars. userId defaults to 'me' (the S2S OAuth app's owner); type is
// 'scheduled' (default) or 'upcoming'.
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)

  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId') || undefined
  const type = searchParams.get('type') || undefined
  if (type && !LIST_TYPES.includes(type as zoomService.WebinarListType)) {
    throw new AppError(400, `Invalid type: ${type} (expected ${LIST_TYPES.join(' or ')})`)
  }

  const result = await zoomService.listWebinars({ userId, type: type as zoomService.WebinarListType | undefined })
  return NextResponse.json(result)
})
