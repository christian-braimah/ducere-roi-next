import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { workspaceProjectId } from '@/lib/server/workspace'
import { loadAllCostsAndReturns } from '@/lib/server/dashboardAggregation'
import { VALID_INTERVALS, bucketByInterval, roiFromTotals, type Interval } from '@/lib/server/roi.service'

// GET /api/dashboard/trends?from=&to=&interval=day|week|month — same data
// as /summary but bucketed into a time series instead of one total.
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)
  const projectId = workspaceProjectId()
  const { searchParams } = new URL(request.url)

  const from = searchParams.get('from') ?? undefined
  const to = searchParams.get('to') ?? undefined

  // Falls back to 'day' for a missing/invalid interval rather than
  // rejecting the request — keeps this endpoint permissive since a bad
  // interval isn't a meaningful error case for a dashboard chart.
  const requestedInterval = searchParams.get('interval')
  const interval: Interval = VALID_INTERVALS.includes(requestedInterval as Interval)
    ? (requestedInterval as Interval)
    : 'day'

  const { costs, returns } = await loadAllCostsAndReturns(projectId, { from, to })

  const costBuckets = bucketByInterval(costs, interval)
  const returnBuckets = bucketByInterval(returns, interval)

  // Union of both bucket sets (not just cost or just return periods) so a
  // period with returns but zero costs — or vice versa — still shows up as
  // its own row instead of being dropped.
  const periods = Array.from(new Set([...Object.keys(costBuckets), ...Object.keys(returnBuckets)])).sort()

  const trends = periods.map((period) => {
    const totalCost = costBuckets[period] || 0
    const totalReturn = returnBuckets[period] || 0
    return {
      period,
      totalCost,
      totalReturn,
      roi: roiFromTotals(totalCost, totalReturn),
    }
  })

  return NextResponse.json(trends)
})
