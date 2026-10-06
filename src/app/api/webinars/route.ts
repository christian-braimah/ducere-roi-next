import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as webinarsService from '@/lib/server/webinars.service'

// GET /api/webinars — the Webinars page's data: every webinar video on the
// website, with Zoom attendance counts where Zoom has them. No attendee
// names or emails are returned.
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)
  return NextResponse.json(await webinarsService.listWebinars())
})
