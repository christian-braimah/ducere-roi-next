import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as periodsService from '@/lib/server/periods.service'
import { getPeriodFunnel } from '@/lib/server/leadFunnel.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// POST /api/projects/:projectId/overview/periods/:periodId/close —
// freezes every figure for the month. Snapshots the qualified and
// not-qualified lead counts at this moment; outcomes themselves stay editable indefinitely regardless
// (see leadOutcomes.repo.ts).
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)

  // The month's leads as the Overview counts them (see leadFunnel.service.ts).
  const { current } = await getPeriodFunnel(projectId, { kind: 'month', key: periodId })
  const period = await periodsService.closePeriod(projectId, periodId, {
    qualifiedLeadCount: current.qualified,
    rejectedInquiries: current.notQualified,
  })
  return NextResponse.json({ period })
})
