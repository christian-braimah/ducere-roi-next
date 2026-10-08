// The Overview's month funnel (see lib/leadFunnel.ts). The month is the one
// the monthly overview describes (monthFocus: the current month from its
// 15th day, otherwise the last complete one), compared with last month: all
// of it, or its first days while the focus month runs. Leads are the Leads
// page's enquiries (not Ducere Portal rows); "Not a lead" is left out.
import * as hubspotService from './hubspot/hubspot.service'
import * as googleAdsService from './google-ads/googleAds.service'
import * as periodsRepo from './firestore/periods.repo'
import { amountEntered, costPer } from './metrics'
import { monthFocus, todayIso } from './quarters'
import { comparableMonthRanges, monthRangeFromId } from '@/lib/monthRange'
import { AWAITING_REVIEW, NOT_A_LEAD } from '@/lib/leadSources'
import { FUNNEL_SOURCES, type FunnelCost, type FunnelCounts, type FunnelSource, type MonthFunnel } from '@/lib/leadFunnel'

type Lead = hubspotService.Lead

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

// Google Ads spend for a range of a month. The BigQuery export is used
// unless it covers only part of the month and a whole-month figure was
// entered by hand (only when the range is the whole month).
async function googleAdsSpend(
  projectId: string,
  monthId: string,
  range: { from: string; to: string },
): Promise<{ spend: number | null; note: string | null }> {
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

function cost(spend: { spend: number | null; note: string | null }, googleAds: FunnelCounts): FunnelCost {
  return {
    spend: spend.spend,
    note: spend.note,
    costPerLead: costPer(spend.spend, googleAds.leads),
    costPerQualified: costPer(spend.spend, googleAds.qualified),
    costPerClient: costPer(spend.spend, googleAds.becameClient),
  }
}

export async function getMonthFunnel(projectId: string, today = todayIso()): Promise<MonthFunnel> {
  const { focus, previous } = monthFocus(today)
  const comparison = comparableMonthRanges(focus.key, today)
  const warehouse = await hubspotService.getWarehouseLookup()
  const previousMonth = monthRangeFromId(previous.key)

  const [focusLeads, previousMonthLeads, currentSpend, priorSpend] = await Promise.all([
    hubspotService.getLeads({ from: focus.from, to: focus.to }, warehouse),
    hubspotService.getLeads(previousMonth, warehouse),
    googleAdsSpend(projectId, focus.key, { from: focus.from, to: focus.to }),
    googleAdsSpend(projectId, previous.key, comparison.previous),
  ])
  const isLead = (lead: Lead) => lead.outcome !== NOT_A_LEAD
  const current = focusLeads.filter(isLead)
  const lastMonth = previousMonthLeads.filter(isLead)
  // While the focus month runs, compare with the same days of last month.
  const prior = lastMonth.filter((l) => createdOn(l) >= comparison.previous.from && createdOn(l) <= comparison.previous.to)

  const fromSource = (leads: Lead[], source: FunnelSource) => leads.filter((l) => funnelSource(l) === source)
  const bySource = FUNNEL_SOURCES.map((source) => ({
    source,
    ...counts(fromSource(current, source)),
    clientsFromPreviousMonth: counts(fromSource(lastMonth, source)).becameClient,
  }))
  const googleAds = counts(fromSource(current, 'Google Ads'))
  const priorGoogleAds = counts(fromSource(prior, 'Google Ads'))

  return {
    focus: { key: focus.key, label: focus.label, from: focus.from, to: focus.to, inProgress: focus.status === 'inProgress' },
    previous: { key: previous.key, label: previous.label, ...comparison.previous },
    current: counts(current),
    prior: counts(prior),
    bySource,
    clientsFromPreviousMonth: counts(lastMonth).becameClient,
    cost: {
      current: cost(currentSpend, googleAds),
      prior: cost(priorSpend, priorGoogleAds),
      googleAds,
      priorGoogleAds,
    },
  }
}
