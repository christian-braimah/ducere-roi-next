import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import { monthRangeFromId, reportingToday } from '@/lib/monthRange'
import { AWAITING_REVIEW } from '@/lib/leadSources'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/leads/awaiting — how many of this month's
// leads are still awaiting advisor review: the sidebar's Leads badge (the
// same count the Leads page shows for the month).
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)
  const month = reportingToday().slice(0, 7)
  if (!hubspotService.isConfigured()) return NextResponse.json({ month, count: 0 })
  const leads = await hubspotService.getLeads(monthRangeFromId(month))
  return NextResponse.json({ month, count: leads.filter((lead) => lead.outcome === AWAITING_REVIEW).length })
})
