import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { loadAllCostsAndReturns } from '@/lib/server/dashboardAggregation'
import { computeRoi } from '@/lib/server/roi.service'

// GET /api/dashboard/summary?from=&to= — single aggregate ROI figure across
// every project the caller owns.
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const { searchParams } = new URL(request.url)

  const { costs, returns } = await loadAllCostsAndReturns(uid, {
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
  })

  return NextResponse.json(computeRoi(costs, returns))
})
