import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { getRole } from '@/lib/server/roles'
import * as periodsService from '@/lib/server/periods.service'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import * as leadOutcomesRepo from '@/lib/server/firestore/leadOutcomes.repo'
import { computeReturn, mediaDriftGap, type Assumptions } from '@/lib/server/metrics'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/overview?period=YYYY-MM — the Overview
// page's single read endpoint. The response is role-shaped SERVER-SIDE
// (not just hidden by the frontend) per HANDOFF.md's role table:
// investment/return are omitted entirely for staff, media spend/drift flag
// are omitted entirely for the CEO — a direct API call can't leak the
// other role's numbers.
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)
  const role = await getRole(uid)

  const { searchParams } = new URL(request.url)
  const periodId = searchParams.get('period') || undefined

  const period = await periodsService.getOrCreatePeriod(projectId, periodId)
  const allPeriods = await periodsService.listPeriods(projectId)

  const leads = await hubspotService.getQualifiedLeads(periodsService.periodDateRange(period.id))

  const mediaSpend = (period.mediaSpend as { googleAds: number; linkedin: number } | undefined) || {
    googleAds: 0,
    linkedin: 0,
  }
  const actualMediaSpend = mediaSpend.googleAds + mediaSpend.linkedin
  const investment = Number(period.investment) || 0
  const qualifiedCount = leads.qualified.length

  const base = {
    role,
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
  }

  if (role === 'ceo') {
    const outcomes = await leadOutcomesRepo.getAll()
    const clientsToDate = Object.values(outcomes).filter((o) => o.outcome === 'Became client').length
    const investedToDate = allPeriods.reduce((sum, p) => sum + (Number(p.investment) || 0), 0)
    const returnResult = computeReturn(investedToDate, clientsToDate, period.assumptions as Assumptions)
    const trend = await periodsService.getPeriodTrend(projectId)

    return NextResponse.json({
      ...base,
      investment,
      agreedFee: Number(period.agreedFee) || 0,
      costPerLead: qualifiedCount > 0 ? investment / qualifiedCount : null,
      assumptions: period.assumptions,
      return: returnResult,
      trend,
    })
  }

  return NextResponse.json({
    ...base,
    mediaSpend: actualMediaSpend,
    // Per-source breakdown, not just the total — staff edits one source at
    // a time (Google Ads manual entry, LinkedIn paste-in), and needs this
    // to merge correctly rather than zeroing out the other source.
    mediaSpendBySource: mediaSpend,
    costPerLead: qualifiedCount > 0 ? actualMediaSpend / qualifiedCount : null,
    mediaDriftGap: mediaDriftGap(investment, Number(period.agreedFee) || 0, actualMediaSpend),
  })
})
