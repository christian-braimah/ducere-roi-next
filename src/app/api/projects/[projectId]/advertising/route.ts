import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as adsInsightsService from '@/lib/server/google-ads/adsInsights.service'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/advertising?from=&to= — a dedicated route
// rather than another `?provider=` branch on the generic /metrics route,
// since this blends three providers (Google Ads via BigQuery, HubSpot,
// GA4) into one reconciliation view instead of returning a single
// provider's metrics in isolation.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const { searchParams } = new URL(request.url)
  const insights = await adsInsightsService.getAdvertisingInsights(uid, {
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
  })

  return NextResponse.json({ insights })
})
