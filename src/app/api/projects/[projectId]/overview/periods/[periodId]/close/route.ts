import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { requireRole } from '@/lib/server/roles'
import * as periodsService from '@/lib/server/periods.service'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// POST /api/projects/:projectId/overview/periods/:periodId/close — CEO
// only (closing freezes every figure, same section as the Return block in
// the prototype). Snapshots the qualified-lead/rejected-inquiry counts at
// this moment; outcomes themselves stay editable indefinitely regardless
// (see leadOutcomes.repo.ts).
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)
  await requireRole(uid, 'ceo')

  const leads = await hubspotService.getQualifiedLeads(periodsService.periodDateRange(periodId))
  const period = await periodsService.closePeriod(projectId, periodId, {
    qualifiedLeadCount: leads.qualified.length,
    rejectedInquiries: leads.rejectedCount,
  })
  return NextResponse.json({ period })
})
