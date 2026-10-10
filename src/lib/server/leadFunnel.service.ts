// The Overview's lead funnel for any period (see lib/leadFunnel.ts and
// lib/overviewPeriods.ts), compared with the period before: all of it, or
// its first days while this one runs. Leads are the Leads page's enquiries
// (not Ducere Portal rows); "Not a lead" is left out.
import * as hubspotService from './hubspot/hubspot.service'
import * as googleAdsService from './google-ads/googleAds.service'
import * as periodsRepo from './firestore/periods.repo'
import { amountEntered, costPer } from './metrics'
import { todayIso } from './quarters'
import { monthRangeFromId, previousPeriodId } from '@/lib/monthRange'
import {
  chartMonths,
  comparisonRange,
  HISTORY_START,
  HISTORY_START_MONTH,
  monthsInRange,
  periodRange,
  TRACKING_START_MONTH,
  wasReviewed,
  type OverviewPeriod,
} from '@/lib/overviewPeriods'
import { AWAITING_REVIEW, NOT_A_LEAD, STILL_IN_PROGRESS } from '@/lib/leadSources'
import { STALE_AFTER_DAYS } from '@/lib/alerts'
import {
  FUNNEL_SOURCES,
  type FunnelCost,
  type FunnelCounts,
  type FunnelMonth,
  type FunnelSource,
  type PeriodFunnel,
} from '@/lib/leadFunnel'

type Lead = hubspotService.Lead
type DateRange = { from: string; to: string }

const QUALIFIED = ['Qualified', 'Became client', 'Still talking', 'In conversation']
const NOT_QUALIFIED = ['Not qualified', 'Went elsewhere', 'Not a fit', 'No response']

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

const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' })
const monthName = (id: string) => shortMonth.format(new Date(`${id}-01T00:00:00Z`))
// More bars than this read better as quarters.
const MAX_MONTH_BARS = 24

// The chart's bars: one per month (one per quarter past two years), with
// whether each is still to come and had advisor review.
function chartBars(months: string[], leads: Lead[], today: string): FunnelMonth[] {
  if (months.length === 0) return []
  const spansYears = months[0].slice(0, 4) !== months[months.length - 1].slice(0, 4)
  const byQuarter = months.length > MAX_MONTH_BARS
  const groups = new Map<string, string[]>()
  for (const id of months) {
    const key = byQuarter ? `${id.slice(0, 4)}-Q${Math.floor((Number(id.slice(5, 7)) - 1) / 3) + 1}` : id
    groups.set(key, [...(groups.get(key) ?? []), id])
  }
  return [...groups.entries()].map(([key, ids]) => {
    const inBar = counts(leads.filter((l) => ids.includes(createdOn(l).slice(0, 7))))
    const year = `'${key.slice(2, 4)}`
    return {
      month: key,
      label: byQuarter ? `${key.slice(5)} ${year}` : spansYears ? `${monthName(key)} ${year}` : monthName(key),
      leads: inBar.leads,
      qualified: inBar.qualified,
      becameClient: inBar.becameClient,
      upcoming: ids.every((id) => id > today.slice(0, 7)),
      reviewed: ids.every((id) => id >= TRACKING_START_MONTH),
    }
  })
}

const fromSource = (leads: Lead[], source: FunnelSource) => leads.filter((l) => funnelSource(l) === source)

export async function getPeriodFunnel(projectId: string, period: OverviewPeriod, today = todayIso()): Promise<PeriodFunnel> {
  const range = periodRange(period, today)
  const compare = comparisonRange(period, today)
  // A month's clients column counts last month's leads, which have had longer to sign.
  const lastMonthId = period.kind === 'month' ? previousPeriodId(period.key) : null
  const lastMonth = lastMonthId && lastMonthId >= HISTORY_START_MONTH ? monthRangeFromId(lastMonthId) : null
  const chart = chartMonths(period, today)

  // Started, not awaited: the lead search and the Google Ads spend don't need
  // it, so they run alongside it (getLeads waits for it itself).
  const warehouse = hubspotService.getWarehouseLookup()
  // One search from the earliest day needed, split up below.
  // A reviewed month's checklist looks at every earlier lead too.
  const hasChecklist = period.kind === 'month' && period.key >= TRACKING_START_MONTH
  const earliest = [range.from, compare?.from, lastMonth?.from, chart[0] ? `${chart[0]}-01` : null, hasChecklist ? HISTORY_START : null]
    .filter((d): d is string => Boolean(d))
    .sort()[0]
  const [allLeads, currentSpend, priorSpend] = await Promise.all([
    hubspotService.getLeads({ from: earliest, to: range.to }, warehouse),
    googleAdsSpend(projectId, range),
    compare ? googleAdsSpend(projectId, compare) : Promise.resolve(null),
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

  const byMonth = chartBars(chart, leads, today)

  // Only a reviewed month has anything to close. Leads whose status comes
  // from the Ducere Portal can't be changed here, so they're never "to update".
  const staleBefore = Date.now() - STALE_AFTER_DAYS * 86_400_000
  const awaitingLeads = current.filter((l) => l.outcome === AWAITING_REVIEW)
  const staleLeads = leads.filter(
    (l) =>
      STILL_IN_PROGRESS.includes(l.outcome) &&
      !l.statusFromWarehouse &&
      createdOn(l) <= range.to &&
      (!l.outcomeUpdatedAt || Date.parse(l.outcomeUpdatedAt) < staleBefore),
  )
  const checklist = hasChecklist
    ? { awaiting: awaitingLeads.length, staleInProgress: staleLeads.length, awaitingLeads, staleLeads }
    : null

  return {
    period: { kind: period.kind, key: period.key, label: range.label, from: range.from, to: range.to, inProgress: range.inProgress },
    comparison: compare ? { label: compare.label, from: compare.from, to: compare.to } : null,
    reviewedComparison: Boolean(compare && wasReviewed(compare) && wasReviewed(range)),
    reviewed: wasReviewed(range),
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
