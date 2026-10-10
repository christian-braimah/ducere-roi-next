import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as adsInsightsService from '@/lib/server/google-ads/adsInsights.service'
import * as periodsRepo from '@/lib/server/firestore/periods.repo'
import { amountEntered } from '@/lib/server/metrics'
import { buildSpendSeries, type EnteredMonth } from '@/lib/server/google-ads/spendSeries'
import { reportingToday } from '@/lib/monthRange'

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
  // Monthly Google Ads totals entered by hand (e.g. imported from a Google
  // Ads report: spend, and clicks/impressions where known) fill in months
  // the BigQuery export doesn't cover. Read alongside the insights.
  const [insights, periods] = await Promise.all([
    adsInsightsService.getAdvertisingInsights(uid, {
      from: searchParams.get('from') ?? undefined,
      to: searchParams.get('to') ?? undefined,
    }),
    periodsRepo.list(projectId),
  ])
  const enteredByMonth = new Map<string, EnteredMonth>()
  const countOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  for (const period of periods) {
    const media = (period.mediaSpend as { googleAds?: number } | undefined) || {}
    if (!amountEntered(media.googleAds, period.googleAdsSet)) continue
    enteredByMonth.set(period.id, {
      cost: Number(media.googleAds) || 0,
      clicks: countOrNull(period.googleAdsClicks),
      impressions: countOrNull(period.googleAdsImpressions),
    })
  }
  const spendSeries = buildSpendSeries({
    range: insights.range,
    today: reportingToday(),
    daily: insights.dailySpend,
    coverage: insights.coverage,
    enteredByMonth,
  })

  return NextResponse.json({ insights: { ...insights, spendSeries } })
})
