import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { workspaceProjectId } from '@/lib/server/workspace'
import { loadAllCostsAndReturns } from '@/lib/server/dashboardAggregation'
import { computeRoi } from '@/lib/server/roi.service'

// GET /api/dashboard/summary?from=&to= — single aggregate ROI figure for
// the shared workspace (the same figures as /api/projects/:id/roi). Not
// called by the app itself.
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)
  const projectId = workspaceProjectId()
  const { searchParams } = new URL(request.url)

  const { costs, returns } = await loadAllCostsAndReturns(projectId, {
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
  })

  return NextResponse.json(computeRoi(costs, returns))
})
