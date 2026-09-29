import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as periodsService from '@/lib/server/periods.service'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'
import * as leadOutcomesRepo from '@/lib/server/firestore/leadOutcomes.repo'
import { computeReturn, mediaDriftGap, type Assumptions } from '@/lib/server/metrics'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/overview?period=YYYY-MM — the Overview
// page's single read endpoint. One shared view for everyone with access to
// the project: all-in investment and media-only spend side by side.
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const { searchParams } = new URL(request.url)
  const periodId = searchParams.get('period') || undefined

  const period = await periodsService.getOrCreatePeriod(projectId, periodId)
  const range = periodsService.periodDateRange(period.id)
  const [allPeriods, leads, outcomes, trend, bigQueryGoogleAdsSpend] = await Promise.all([
    periodsService.listPeriods(projectId),
    hubspotService.getQualifiedLeads(range),
    leadOutcomesRepo.getAll(),
    periodsService.getPeriodTrend(projectId),
    // Google Ads spend comes from the BigQuery transfer when it's set up;
    // the manually stored figure is only a fallback for when it isn't (or
    // the query fails), so the two can never be added together.
    googleAdsService.getTotalSpend(range).catch((err: unknown) => {
      console.error('Overview: Google Ads spend from BigQuery failed', err)
      return null
    }),
  ])

  const storedMediaSpend = (period.mediaSpend as { googleAds: number; linkedin: number } | undefined) || {
    googleAds: 0,
    linkedin: 0,
  }
  const mediaSpendBySource = {
    googleAds: bigQueryGoogleAdsSpend ?? (Number(storedMediaSpend.googleAds) || 0),
    linkedin: Number(storedMediaSpend.linkedin) || 0,
  }
  const mediaSpend = mediaSpendBySource.googleAds + mediaSpendBySource.linkedin
  const investment = Number(period.investment) || 0
  const agreedFee = Number(period.agreedFee) || 0
  const qualifiedCount = leads.qualified.length

  const clientsToDate = Object.values(outcomes).filter((o) => o.outcome === 'Became client').length
  const investedToDate = allPeriods.reduce((sum, p) => sum + (Number(p.investment) || 0), 0)

  return NextResponse.json({
    period: {
      id: period.id,
      label: period.label,
      status: period.status,
      closedAt: period.closedAt || null,
      restated: Boolean(period.restated),
      restateReason: period.restateReason || null,
      restatedAt: period.restatedAt || null,
      restatedBy: period.restatedBy || null,
      unlocked: Boolean(period.unlocked),
      locked: period.locked,
    },
    periods: allPeriods.map((p) => ({ id: p.id, label: p.label as string })),
    leads: leads.qualified,
    rejectedCount: leads.rejectedCount,
    commentary: period.commentary,
    reach: period.reach,
    investment,
    agreedFee,
    costPerLead: qualifiedCount > 0 ? investment / qualifiedCount : null,
    mediaSpend,
    mediaSpendBySource,
    googleAdsSpendSource: bigQueryGoogleAdsSpend === null ? 'manual' : 'bigquery',
    mediaCostPerLead: qualifiedCount > 0 ? mediaSpend / qualifiedCount : null,
    mediaDriftGap: mediaDriftGap(investment, agreedFee, mediaSpend),
    assumptions: period.assumptions,
    return: computeReturn(investedToDate, clientsToDate, period.assumptions as Assumptions),
    trend,
  })
})
