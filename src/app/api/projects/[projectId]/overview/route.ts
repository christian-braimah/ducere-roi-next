import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as periodsService from '@/lib/server/periods.service'
import * as periodsRepo from '@/lib/server/firestore/periods.repo'
import { countLeads } from '@/lib/server/leadFunnel.service'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'
import * as leadOutcomesRepo from '@/lib/server/firestore/leadOutcomes.repo'
import {
  amountEntered,
  costPer,
  resolveMediaSpend,
  toDateFigures,
  type ResolvedMedia,
} from '@/lib/server/metrics'
import { comparableMonthRanges, previousPeriodId } from '@/lib/monthRange'
import { todayIso } from '@/lib/server/quarters'
import { withViewedPeriod } from '@/lib/server/periodDefaults'

type Context = { params: Promise<{ projectId: string }> }

type StoredMedia = { googleAds?: number; linkedin?: number }

function storedMedia(period: Record<string, unknown> | null): StoredMedia {
  return (period?.mediaSpend as StoredMedia | undefined) || {}
}

function mediaFor(period: Record<string, unknown> | null, bigQueryGoogleAds: number | null): ResolvedMedia {
  const media = storedMedia(period)
  return resolveMediaSpend({
    bigQueryGoogleAds,
    manualGoogleAds: media.googleAds,
    manualGoogleAdsSet: period?.googleAdsSet,
    linkedin: media.linkedin,
    linkedinSet: period?.linkedinSet,
  })
}

// GET /api/projects/:projectId/overview?period=YYYY-MM
// This month's cost and leads, the previous month for comparison, and the
// running count of clients won. While the month is still running, live
// figures (leads, BigQuery spend) are compared with the same elapsed days of
// the previous month, not all of it; monthly entries compare month for month. Modelled revenue is not part of this response.
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const { searchParams } = new URL(request.url)
  const periodId = searchParams.get('period') || undefined

  // A read only: a month with nothing saved yet reads as its default and
  // isn't created (the first save or close creates it).
  const { period } = await periodsService.getPeriod(projectId, periodId)
  const range = periodsService.periodDateRange(period.id)
  const previousId = previousPeriodId(period.id)
  const comparison = comparableMonthRanges(period.id, todayIso())
  const previousRange = comparison.previous

  const [storedPeriods, leads, previousLeads, outcomes, trend, bigQuerySpend, previousBigQuerySpendResult, previousPeriod] =
    await Promise.all([
      periodsService.listPeriods(projectId),
      // Counted like the Overview's lead funnel, from the shared HubSpot lists (see leadFunnel.service.ts).
      countLeads(range),
      countLeads(previousRange).catch((err: unknown) => {
        console.error('Overview: previous month leads failed', err)
        return null
      }),
      leadOutcomesRepo.getAll(),
      periodsService.getPeriodTrend(projectId),
      googleAdsService.getSpendForRange(range).catch((err: unknown) => {
        console.error('Overview: Google Ads spend from BigQuery failed', err)
        return { amount: null, note: null }
      }),
      googleAdsService.getSpendForRange(previousRange).catch(() => ({ amount: null, note: null })),
      periodsRepo.get(projectId, previousId),
    ])

  // The viewed month counts in the month list and to-date figures whether
  // or not it's stored yet, as it did when reading it stored it.
  const allPeriods = withViewedPeriod(storedPeriods, period)

  // The export covering only part of a month (it began mid-month) is
  // incomplete, so a monthly figure entered by hand, e.g. from a Google Ads
  // report, takes priority; the Google Ads field stays editable for it.
  function exportFor(record: Record<string, unknown> | null, spend: { amount: number | null; note: string | null }) {
    const manualEntered = amountEntered(storedMedia(record).googleAds, record?.googleAdsSet)
    const useManual = Boolean(spend.note) && manualEntered
    return {
      amount: useManual ? null : spend.amount,
      // Still partial when no manual figure replaced it.
      partialNote: !useManual ? spend.note : null,
      editable: Boolean(spend.note) || spend.amount == null,
    }
  }
  const current = exportFor(period, bigQuerySpend)
  const prior = exportFor(previousPeriod, previousBigQuerySpendResult)
  const bigQueryGoogleAdsSpend = current.amount
  const media = mediaFor(period, bigQueryGoogleAdsSpend)
  // LinkedIn Ads aren't run every month, so a month without a LinkedIn
  // figure isn't flagged; the label just says which channels the total covers.
  const mediaNote =
    [media.note, current.partialNote]
      .flatMap((note) => (note ? note.split('. ') : []))
      .filter((note) => note !== 'LinkedIn Ads spend not entered')
      .join('. ') || null
  const mediaChannels = [media.googleAds != null ? 'Google Ads' : null, media.linkedin != null ? 'LinkedIn Ads' : null]
    .filter(Boolean)
    .join(' and ')
  // If either month's Google Ads figure is still partial, a change in media
  // spend would mostly reflect the missing days, so it isn't compared.
  const previousMedia = mediaFor(previousPeriod, prior.amount)
  // A monthly Google Ads total entered by hand covers the whole month, so it
  // can't stand in for the first few days of last month while this month is
  // still running (it made October's 5 days read as -86% against all of
  // September).
  const priorIsWholeMonthFigure =
    comparison.elapsedDays != null &&
    prior.amount == null &&
    amountEntered(storedMedia(previousPeriod).googleAds, previousPeriod?.googleAdsSet)
  const mediaComparable = !current.partialNote && !prior.partialNote && !priorIsWholeMonthFigure

  const investmentEntered = amountEntered(period.investment, period.investmentSet)
  const investment = investmentEntered ? Number(period.investment) || 0 : null
  const qualifiedCount = leads.qualified
  const becameClient = leads.becameClient

  const previousInvestmentEntered = previousPeriod
    ? amountEntered(previousPeriod.investment, previousPeriod.investmentSet)
    : false
  const previousInvestment = previousInvestmentEntered ? Number(previousPeriod?.investment) || 0 : null
  const previousQualified = previousLeads ? previousLeads.qualified : null
  const previousBecame = previousLeads ? previousLeads.becameClient : null

  const clientsWon = Object.values(outcomes).filter((outcome) => outcome.outcome === 'Became client').length
  const manual = storedMedia(period)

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
    periods: allPeriods.map((item) => ({ id: item.id, label: item.label as string })),
    // The leads table moved to the Leads page; kept empty for older clients.
    leads: [],
    rejectedCount: leads.notQualified,
    inputs: {
      investment,
      investmentEntered,
      linkedin: amountEntered(manual.linkedin, period.linkedinSet) ? Number(manual.linkedin) || 0 : null,
      linkedinEntered: amountEntered(manual.linkedin, period.linkedinSet),
      googleAdsManual: amountEntered(manual.googleAds, period.googleAdsSet) ? Number(manual.googleAds) || 0 : null,
      googleAdsEntered: amountEntered(manual.googleAds, period.googleAdsSet),
      // Null when the Google Ads field should be editable (no export data, or only part of the month).
      googleAdsFromBigQuery: current.editable ? null : bigQueryGoogleAdsSpend,
    },
    headline: {
      investment,
      mediaSpend: media.amount,
      mediaNote,
      mediaChannels: mediaChannels || null,
      qualifiedLeads: qualifiedCount,
      becameClient,
      costPerLead: costPer(investment, qualifiedCount),
      mediaCostPerLead: costPer(media.amount, qualifiedCount),
    },
    previous: {
      investment: previousInvestment,
      mediaSpend: mediaComparable ? previousMedia.amount : null,
      qualifiedLeads: previousQualified,
      becameClient: previousBecame,
      costPerLead: previousQualified == null ? null : costPer(previousInvestment, previousQualified),
      mediaCostPerLead:
        previousQualified == null || !mediaComparable ? null : costPer(previousMedia.amount, previousQualified),
    },
    comparison: { previous: comparison.previous, elapsedDays: comparison.elapsedDays },
    toDate: toDateFigures(allPeriods, clientsWon),
    trend,
  })
})
