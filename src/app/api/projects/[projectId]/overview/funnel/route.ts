import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import { getMonthFunnel } from '@/lib/server/leadFunnel.service'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/overview/funnel — the Overview's "From lead
// to client" and "What it cost": the monthly overview's month, by source and
// status, with its Google Ads spend (see leadFunnel.service.ts).
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)
  if (!hubspotService.isConfigured()) throw new AppError(503, 'HubSpot is not connected')
  return NextResponse.json(await getMonthFunnel(projectId))
})
