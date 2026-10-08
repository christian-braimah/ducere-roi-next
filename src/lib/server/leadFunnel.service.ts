// The Overview's lead funnel for any period (see lib/leadFunnel.ts and
// lib/overviewPeriods.ts), compared with the period before: all of it, or
// its first days while this one runs. Leads are the Leads page's enquiries
// (not Ducere Portal rows); "Not a lead" is left out.
import * as hubspotService from './hubspot/hubspot.service'
import * as googleAdsService from './google-ads/googleAds.service'
import * as periodsRepo from './firestore/periods.repo'
import * as leadOutcomesRepo from './firestore/leadOutcomes.repo'
import { amountEntered, costPer } from './metrics'
import { todayIso } from './quarters'
import { monthRangeFromId, previousPeriodId } from '@/lib/monthRange'
import { comparisonRange, monthsInRange, periodRange, TRACKING_START_MONTH, type OverviewPeriod } from '@/lib/overviewPeriods'
import { AWAITING_REVIEW, NOT_A_LEAD, STILL_IN_PROGRESS } from '@/lib/leadSources'
import {
  FUNNEL_SOURCES,
  type FunnelCost,
  type FunnelCounts,
  type FunnelSource,
  type PeriodFunnel,
} from '@/lib/leadFunnel'

type Lead = hubspotService.Lead
type DateRange = { from: string; to: string }

const QUALIFIED = ['Qualified', 'Became client', 'Still talking', 'In conversation']
const NOT_QUALIFIED = ['Not qualified', 'Went elsewhere', 'Not a fit', 'No response']
// An earlier lead still in progress with no update for this long needs one before its month closes.
const STALE_AFTER_DAYS = 30

// One row per lead: the ad that brought them, else how they got in touch.
// Google Ads means a tagged ad click (the Leads page's "Google Ads"), not
// HubSpot's paid-search class, which also catches e.g. chatgpt.com visits;
// or a lead added by hand with Google Ads as its source.
function funnelSource(lead: Lead): FunnelSource {
  if (lead.origin.trafficSource === 'Google Ads' || (lead.addedByHand && lead.source === 'Google Ads')) return 'Google Ads'
  const cameIn = lead.origin.cameInThrough
  if (cameIn === 'Form' || cameIn === 'Footer form') return 'Form'
  if (cameIn === 'Zoom') return 'Zoom'
  return 'Other'
}

function counts(leads: Lead[]): FunnelCounts {
  return {
    leads: leads.length,
    reviewed: leads.filter((l) => l.outcome !== AWAITING_REVIEW).length,
    qualified: leads.filter((l) => QUALIFIED.includes(l.outcome)).length,
    notQualified: leads.filter((l) => NOT_QUALIFIED.includes(l.outcome)).length,
    awaiting: leads.filter((l) => l.outcome === AWAITING_REVIEW).length,
    becameClient: leads.filter((l) => l.outcome === 'Became client').length,
  }
}

const createdOn = (lead: Lead) => (lead.createdAt ?? '').slice(0, 10)
const within = (range: DateRange) => (lead: Lead) => createdOn(lead) >= range.from && createdOn(lead) <= range.to
const isLead = (lead: Lead) => lead.outcome !== NOT_A_LEAD

// Google Ads spend for part of one month. The BigQuery export is used unless
// it covers only part of the month and a whole-month figure was entered by
// hand (only when the range is the whole month).
async function monthSpend(projectId: string, monthId: string, range: DateRange): Promise<{ spend: number | null; note: string | null }> {
  const [exported, period] = await Promise.all([
    googleAdsService.getSpendForRange(range).catch((err: unknown) => {
      console.error('Lead funnel: Google Ads spend failed', err)
      return { amount: null, note: null }
    }),
    periodsRepo.get(projectId, monthId),
  ])
  const whole = monthRangeFromId(monthId)
  const isWholeMonth = range.from === whole.from && range.to === whole.to
  const media = (period?.mediaSpend as { googleAds?: number } | undefined) ?? {}
  const manual = amountEntered(media.googleAds, period?.googleAdsSet) ? Number(media.googleAds) || 0 : null
  if (isWholeMonth && manual != null && (exported.amount == null || exported.note)) return { spend: manual, note: null }
  return { spend: exported.amount, note: exported.note }
}

// A range's Google Ads spend, month by month. Null when no month has a figure.
async function googleAdsSpend(projectId: string, range: DateRange): Promise<{ spend: number | null; note: string | null }> {
  const parts = await Promise.all(
    monthsInRange(range).map((id) => {
      const month = monthRangeFromId(id)
      return monthSpend(projectId, id, { from: range.from > month.from ? range.from : month.from, to: range.to < month.to ? range.to : month.to })
    }),
  )
  const known = parts.filter((p) => p.spend != null)
  const notes = [...new Set(parts.map((p) => p.note).filter(Boolean))]
  return {
    spend: known.length > 0 ? known.reduce((sum, p) => sum + (p.spend ?? 0), 0) : null,
    note: notes.join('. ') || null,
  }
}

function cost(spend: { spend: number | null; note: string | null }, googleAds: FunnelCounts): FunnelCost {
  return {
    spend: spend.spend,
    note: spend.note,
    costPerLead: costPer(spend.spend, googleAds.leads),
    costPerQualified: costPer(spend.spend, googleAds.qualified),
    costPerClient: costPer(spend.spend, googleAds.becameClient),
  }
}

// A range's lead counts, as the funnel counts them (for the AI overview's facts).
export async function countLeads(range: DateRange): Promise<FunnelCounts> {
  return counts((await hubspotService.getLeads(range)).filter(isLead))
}

const fromSource = (leads: Lead[], source: FunnelSource) => leads.filter((l) => funnelSource(l) === source)

export async function getPeriodFunnel(projectId: string, period: OverviewPeriod, today = todayIso()): Promise<PeriodFunnel> {
  const range = periodRange(period, today)
  const compare = comparisonRange(period, today)
  // A month's clients column counts last month's leads, which have had longer to sign.
  const lastMonthId = period.kind === 'month' ? previousPeriodId(period.key) : null
  const lastMonth = lastMonthId && lastMonthId >= TRACKING_START_MONTH ? monthRangeFromId(lastMonthId) : null

  const warehouse = await hubspotService.getWarehouseLookup()
  // One search from the earliest day needed, split up below.
  const earliest = [range.from, compare?.from, lastMonth?.from].filter((d): d is string => Boolean(d)).sort()[0]
  const [allLeads, currentSpend, priorSpend, outcomes] = await Promise.all([
    hubspotService.getLeads({ from: earliest, to: range.to }, warehouse),
    googleAdsSpend(projectId, range),
    compare ? googleAdsSpend(projectId, compare) : Promise.resolve(null),
    period.kind === 'month' ? leadOutcomesRepo.getAll() : Promise.resolve(null),
  ])
  const leads = allLeads.filter(isLead)
  const current = leads.filter(within(range))
  const prior = compare ? leads.filter(within(compare)) : null
  const clientsFrom = lastMonth ? leads.filter(within(lastMonth)) : current

  const bySource = FUNNEL_SOURCES.map((source) => ({
    source,
    ...counts(fromSource(current, source)),
    clients: counts(fromSource(clientsFrom, source)).becameClient,
  }))
  const googleAds = counts(fromSource(current, 'Google Ads'))
  const priorGoogleAds = prior ? counts(fromSource(prior, 'Google Ads')) : null

  const byMonth =
    period.kind === 'month'
      ? []
      : monthsInRange(range).map((month) => {
          const inMonth = counts(current.filter((l) => createdOn(l).startsWith(month)))
          return { month, leads: inMonth.leads, qualified: inMonth.qualified, becameClient: inMonth.becameClient }
        })

  const staleBefore = Date.now() - STALE_AFTER_DAYS * 86_400_000
  const checklist = outcomes
    ? {
        awaiting: counts(current).awaiting,
        staleInProgress: Object.values(outcomes).filter(
          (o) => STILL_IN_PROGRESS.includes(o.outcome) && (!o.outcomeUpdatedAt || Date.parse(o.outcomeUpdatedAt) < staleBefore),
        ).length,
      }
    : null

  return {
    period: { kind: period.kind, key: period.key, label: range.label, from: range.from, to: range.to, inProgress: range.inProgress },
    comparison: compare ? { label: compare.label, from: compare.from, to: compare.to } : null,
    current: counts(current),
    prior: prior ? counts(prior) : null,
    bySource,
    clientsColumn: {
      label: lastMonthId && lastMonth
        ? `Clients from ${periodRange({ kind: 'month', key: lastMonthId }, today).label.split(' ')[0]}`
        : 'Clients so far',
      total: counts(clientsFrom).becameClient,
    },
    cost: {
      current: cost(currentSpend, googleAds),
      prior: priorSpend && priorGoogleAds ? cost(priorSpend, priorGoogleAds) : null,
      googleAds,
      priorGoogleAds,
    },
    byMonth,
    checklist,
  }
}
