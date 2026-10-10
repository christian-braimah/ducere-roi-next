// The Alerts page's alerts (see lib/alerts.ts), worked out from data the app
// already reads: the shared HubSpot lead lists, the month records, the
// Google Ads export's coverage and the LinkedIn uploads. Nothing is stored,
// so an alert disappears once it's dealt with.
import * as hubspotService from './hubspot/hubspot.service'
import * as googleAdsService from './google-ads/googleAds.service'
import * as googleAnalyticsService from './google-analytics/googleAnalytics.service'
import * as periodsService from './periods.service'
import * as integrationsRepo from './firestore/integrations.repo'
import * as linkedinImportsRepo from './firestore/linkedinImports.repo'
import { coverageOf, partialCoverageNote, type Coverage } from './google-ads/coverage'
import { amountEntered } from './metrics'
import { upstreamReason } from './upstreamReason'
import { todayIso } from './quarters'
import { addDays, monthRangeFromId } from '@/lib/monthRange'
import { formatDate } from '@/lib/formatDate'
import { HISTORY_START, monthsInRange, TRACKING_START, TRACKING_START_MONTH } from '@/lib/overviewPeriods'
import { AWAITING_REVIEW, NOT_A_LEAD, STILL_IN_PROGRESS } from '@/lib/leadSources'
import { CLOSE_OVERDUE_DAYS, LINKEDIN_STALE_DAYS, STALE_AFTER_DAYS, type Alert, type Alerts } from '@/lib/alerts'

const DAY_MS = 86_400_000
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const labelOf = (monthId: string) => monthName.format(new Date(`${monthId}-01T00:00:00Z`))
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

// Where each alert's button goes: the Overview's month, with the review
// modal or the cost panel open.
const monthHref = (monthId: string, extra = '') => `/?view=month&period=${monthId}${extra}`

// A small GA4 request shows whether the connection works. Its result is kept
// for a while: the sidebar asks for alerts on every page, and GA4 has quotas.
const GA_CHECK_MS = 10 * 60_000
const gaChecks = new Map<string, { at: number; error: string | null }>()

async function checkGoogleAnalytics(propertyId: string, today: string): Promise<string | null> {
  const cached = gaChecks.get(propertyId)
  if (cached && Date.now() - cached.at < GA_CHECK_MS) return cached.error
  const yesterday = addDays(today, -1)
  const error = await googleAnalyticsService
    .getUserTotals(propertyId, { startDate: yesterday, endDate: yesterday })
    .then(
      () => null,
      (err: unknown) => {
        console.error('Alerts: Google Analytics check failed', err)
        return upstreamReason(err)
      },
    )
  gaChecks.set(propertyId, { at: Date.now(), error })
  return error
}

export async function getAlerts(projectId: string, uid: string, today = todayIso()): Promise<Alerts> {
  const alerts: Alert[] = []
  const currentMonth = today.slice(0, 7)
  const reviewedMonths = monthsInRange({ from: TRACKING_START, to: today })
  const endedMonths = reviewedMonths.filter((id) => id < currentMonth)

  const [leadsResult, periods, coverageResult, linkedinImports, ga] = await Promise.all([
    hubspotService.isConfigured()
      ? hubspotService.getLeads({ from: HISTORY_START, to: today }).then(
          (leads) => ({ leads, error: null }),
          (err: unknown) => {
            console.error('Alerts: HubSpot leads failed', err)
            return { leads: null, error: upstreamReason(err) }
          },
        )
      : Promise.resolve({ leads: null, error: 'HubSpot is not connected' }),
    periodsService.listPeriods(projectId),
    googleAdsService.isConfigured()
      ? googleAdsService.getSpendCoverage().then(
          (coverage): { coverage: Coverage | null; error: string | null } => ({ coverage, error: null }),
          (err: unknown) => {
            console.error('Alerts: Google Ads coverage failed', err)
            return { coverage: null, error: upstreamReason(err) }
          },
        )
      : Promise.resolve({ coverage: null, error: null }),
    linkedinImportsRepo.listImports(projectId),
    // The GA4 connection and, when connected, its health check, alongside the
    // other sources rather than after them. checkGoogleAnalytics never
    // rejects (a failure becomes its error text).
    integrationsRepo.getIntegration(uid, 'googleAnalytics').then(async (integration) => {
      const propertyId = integration?.connected && integration.propertyId ? String(integration.propertyId) : null
      return { propertyId, error: propertyId ? await checkGoogleAnalytics(propertyId, today) : null }
    }),
  ])
  const periodById = new Map(periods.map((p) => [p.id, p]))
  const isOpen = (monthId: string) => periodById.get(monthId)?.status !== 'closed'
  const costsEntered = (monthId: string) => {
    const p = periodById.get(monthId)
    return Boolean(p && amountEntered(p.investment, p.investmentSet))
  }

  // Leads: awaiting review per reviewed month, and quiet leads to update.
  const awaitingByMonth = new Map<string, number>()
  // When each quiet lead arrived: a month's checklist only counts those that
  // arrived by its end, so "ready to close" here matches the checklist.
  const staleArrivals: string[] = []
  if (leadsResult.leads) {
    const staleBefore = Date.now() - STALE_AFTER_DAYS * DAY_MS
    for (const lead of leadsResult.leads) {
      if (lead.outcome === NOT_A_LEAD) continue
      const month = (lead.createdAt ?? '').slice(0, 7)
      if (lead.outcome === AWAITING_REVIEW && month >= TRACKING_START_MONTH) {
        awaitingByMonth.set(month, (awaitingByMonth.get(month) ?? 0) + 1)
      }
      if (
        STILL_IN_PROGRESS.includes(lead.outcome) &&
        !lead.statusFromWarehouse &&
        (!lead.outcomeUpdatedAt || Date.parse(lead.outcomeUpdatedAt) < staleBefore)
      ) {
        staleArrivals.push((lead.createdAt ?? '').slice(0, 10))
      }
    }
    for (const month of [...awaitingByMonth.keys()].sort().reverse()) {
      const count = awaitingByMonth.get(month)!
      alerts.push({
        id: `awaiting-${month}`,
        group: 'action',
        kind: 'leadsAwaitingReview',
        title: `${plural(count, 'lead', 'leads')} awaiting review`,
        detail: 'Mark each one Qualified, Not qualified, Became client or Not a lead.',
        period: labelOf(month),
        action: { label: 'Review', href: monthHref(month, '&review=awaiting') },
      })
    }
    const stale = staleArrivals.length
    if (stale > 0) {
      alerts.push({
        id: 'stale',
        group: 'action',
        kind: 'leadsToUpdate',
        title: `${plural(stale, 'earlier lead', 'earlier leads')} to update`,
        detail: `Still in progress with no status change in ${STALE_AFTER_DAYS} days. Confirm where each one stands.`,
        period: null,
        action: { label: 'Update', href: monthHref(currentMonth, '&review=stale') },
      })
    }
  }

  // Months that have ended: costs, closing, overdue.
  for (const month of [...endedMonths].reverse()) {
    if (!isOpen(month)) continue
    const label = labelOf(month)
    const monthEnd = monthRangeFromId(month).to
    const staleByThen = staleArrivals.filter((day) => day <= monthEnd).length
    const ready = Boolean(leadsResult.leads) && !awaitingByMonth.get(month) && staleByThen === 0 && costsEntered(month)
    if (!costsEntered(month)) {
      alerts.push({
        id: `costs-${month}`,
        group: 'action',
        kind: 'costsMissing',
        title: 'Costs not entered',
        detail: 'Enter the month’s all-in cost so it can be closed.',
        period: label,
        action: { label: 'Enter costs', href: monthHref(month, '&costs=open') },
      })
    }
    if (ready) {
      alerts.push({
        id: `ready-${month}`,
        group: 'action',
        kind: 'monthReadyToClose',
        title: `${label.split(' ')[0]} is ready to close`,
        detail: 'Every lead is reviewed and costs are entered. Closing locks the month’s costs.',
        period: label,
        action: { label: 'Close', href: monthHref(month) },
      })
    } else if (today > addDays(monthRangeFromId(month).to, CLOSE_OVERDUE_DAYS)) {
      alerts.push({
        id: `overdue-${month}`,
        group: 'action',
        kind: 'monthOverdue',
        title: `${label.split(' ')[0]} is overdue to close`,
        detail: `It ended more than ${CLOSE_OVERDUE_DAYS} days ago and is still open.`,
        period: label,
        action: { label: 'Go to checklist', href: monthHref(month) },
      })
    }
  }

  // Data health: the Google Ads export for ended months without a figure entered by hand.
  if (coverageResult.coverage) {
    for (const month of [...endedMonths].reverse()) {
      const covered = coverageOf(monthRangeFromId(month), coverageResult.coverage)
      if (covered === 'all') continue
      const manual = (periodById.get(month)?.mediaSpend as { googleAds?: number } | undefined)?.googleAds
      if (amountEntered(manual, periodById.get(month)?.googleAdsSet)) continue
      alerts.push({
        id: `ads-${month}`,
        group: 'data',
        kind: 'googleAdsIncomplete',
        title: covered === 'part' ? 'Google Ads data incomplete' : 'No Google Ads data',
        detail:
          covered === 'part'
            ? `${partialCoverageNote(coverageResult.coverage)}, so the month’s spend is understated. Enter the month’s figure from Google Ads.`
            : 'The export has nothing for this month. Enter the month’s figure from Google Ads.',
        period: labelOf(month),
        action: { label: 'Enter figure', href: monthHref(month, '&costs=open') },
      })
    }
  }

  // Data health: the LinkedIn Page Analytics exports.
  const uploads = Object.values(linkedinImports)
    .map((imported) => imported.uploadedAt)
    .filter(Boolean)
    .sort()
  const latest = uploads[uploads.length - 1]
  if (!latest) {
    alerts.push({
      id: 'linkedin-none',
      group: 'data',
      kind: 'linkedinOutOfDate',
      title: 'No LinkedIn export uploaded',
      detail: 'LinkedIn has no API here, so its figures come from the Page Analytics exports.',
      period: null,
      action: { label: 'Upload', href: '/social' },
    })
  } else if (Date.parse(latest) < Date.now() - LINKEDIN_STALE_DAYS * DAY_MS) {
    alerts.push({
      id: 'linkedin-stale',
      group: 'data',
      kind: 'linkedinOutOfDate',
      title: 'LinkedIn export out of date',
      detail: `Last uploaded ${formatDate(latest)}, so recent LinkedIn figures are missing.`,
      period: null,
      action: { label: 'Upload', href: '/social' },
    })
  }

  // Data health: connections that failed or aren't set up.
  if (leadsResult.error) {
    alerts.push({
      id: 'connection-hubspot',
      group: 'data',
      kind: 'connectionFailing',
      title: 'HubSpot couldn’t be reached',
      detail: `Leads and their figures are unavailable: ${leadsResult.error}.`,
      period: null,
      action: { label: 'View', href: '/leads' },
    })
  }
  if (coverageResult.error) {
    alerts.push({
      id: 'connection-ads',
      group: 'data',
      kind: 'connectionFailing',
      title: 'Google Ads data couldn’t be read',
      detail: `The BigQuery export failed: ${coverageResult.error}.`,
      period: null,
      action: { label: 'View', href: '/ads' },
    })
  }
  if (!ga.propertyId) {
    alerts.push({
      id: 'connection-ga',
      group: 'data',
      kind: 'connectionFailing',
      title: 'Google Analytics isn’t connected',
      detail: 'Website figures are left out of the Overview and the Website page.',
      period: null,
      action: { label: 'View', href: '/website' },
    })
  } else {
    const gaError = ga.error
    if (gaError) {
      alerts.push({
        id: 'connection-ga',
        group: 'data',
        kind: 'connectionFailing',
        title: 'Google Analytics couldn’t be reached',
        detail: `Website figures are unavailable: ${gaError}.`,
        period: null,
        action: { label: 'View', href: '/website' },
      })
    }
  }

  return { alerts, actionCount: alerts.filter((alert) => alert.group === 'action').length }
}
