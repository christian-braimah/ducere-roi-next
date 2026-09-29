// Builds the AI overview's `QuarterFacts` — every number the Overview page's
// quarter comparison shows and the model narrates. Deliberately plain code:
// the model is never asked to add, subtract or compare anything itself.
import { createHash } from 'node:crypto'
import type {
  MetricChange,
  MetricFacts,
  MetricKey,
  MetricKind,
  MetricPolarity,
  MetricUnit,
  QuarterFacts,
  QuarterInfo,
  QuarterValue,
} from '@/lib/aiOverview/types'
import type { Role } from '../roles'
import type { PeriodRecord } from '../firestore/periods.repo'
import * as integrationsRepo from '../firestore/integrations.repo'
import * as hubspotService from '../hubspot/hubspot.service'
import * as googleAnalyticsService from '../google-analytics/googleAnalytics.service'
import * as googleAdsService from '../google-ads/googleAds.service'
import {
  monthIdsInRange,
  previousQuarter,
  quarterInfo,
  quarterRange,
  sameElapsedWindow,
  splitRangeByMonth,
  todayIso,
  type DateRange,
} from '../quarters'

type Raw = Partial<Record<MetricKey, { value: number | null; note?: string }>>

// What one quarter's raw figures were computed from, so a complete
// quarter's figures can be reused (frozen) until its inputs change.
export type RawQuarterCache = Record<string, { hash: string; raw: Raw }>

type Sources = {
  gaPropertyId: string | null
  hubspot: boolean
  ads: Awaited<ReturnType<typeof googleAdsService.getDiscoveredTables>> | null
  unavailable: string[]
}

type MetricDef = {
  key: MetricKey
  label: string
  unit: MetricUnit
  kind: MetricKind
  polarity: MetricPolarity
  source: 'periods' | 'hubspot' | 'ga' | 'ads' | 'computed'
}

// Order here is the order the comparison table shows. Role-shaped the same
// way as GET /overview: the CEO sees total investment, staff see media
// spend — neither ever receives the other's figure.
function metricDefs(role: Role): MetricDef[] {
  const spend: MetricDef =
    role === 'ceo'
      ? { key: 'investment', label: 'Total investment', unit: 'usd', kind: 'manual', polarity: 'neutral', source: 'periods' }
      : { key: 'mediaSpend', label: 'Media spend', unit: 'usd', kind: 'manual', polarity: 'neutral', source: 'periods' }
  return [
    spend,
    { key: 'qualifiedLeads', label: 'Qualified leads', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot' },
    { key: 'costPerLead', label: role === 'ceo' ? 'Cost per lead, all in' : 'Cost per lead, media only', unit: 'usd', kind: 'computed', polarity: 'downIsGood', source: 'computed' },
    { key: 'becameClient', label: 'Leads marked became client', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot' },
    { key: 'websiteActiveUsers', label: 'Website active users', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ga' },
    { key: 'websiteNewUsers', label: 'Website new users', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ga' },
    { key: 'contactFormSubmissions', label: 'Contact form submissions', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot' },
    { key: 'socialContacts', label: 'Social contacts', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot' },
    { key: 'linkedinReach', label: 'LinkedIn reach', unit: 'count', kind: 'manual', polarity: 'upIsGood', source: 'periods' },
    { key: 'adsSpend', label: 'Google Ads spend', unit: 'usd', kind: 'live', polarity: 'neutral', source: 'ads' },
    { key: 'adsClicks', label: 'Google Ads clicks', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ads' },
    { key: 'adsConversions', label: 'Google Ads conversions', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ads' },
  ]
}

async function resolveSources(uid: string): Promise<Sources> {
  const unavailable: string[] = []

  const ga = await integrationsRepo.getIntegration(uid, 'googleAnalytics')
  const gaPropertyId = ga?.connected && ga.propertyId ? String(ga.propertyId) : null
  if (!gaPropertyId) unavailable.push('Google Analytics is not connected, so website figures are left out.')

  const hubspot = hubspotService.isConfigured()
  if (!hubspot) unavailable.push('HubSpot is not connected, so lead, form and social figures are left out.')

  let ads: Sources['ads'] = null
  if (googleAdsService.isConfigured()) {
    ads = await googleAdsService.getDiscoveredTables().catch(() => {
      unavailable.push('Google Ads data could not be read, so ad figures are left out.')
      return null
    })
  } else {
    unavailable.push('Google Ads is not configured, so ad figures are left out.')
  }

  return { gaPropertyId, hubspot, ads, unavailable }
}

// Manual monthly figures. A period doc is auto-created with zeros the first
// time a month is viewed, so "entered" means a non-zero value, not just
// that the doc exists.
function sumManual(
  periodsById: Map<string, PeriodRecord>,
  months: string[],
  pick: (period: PeriodRecord) => number,
): { value: number | null; note?: string } {
  const entered = months.map((m) => periodsById.get(m)).filter((p): p is PeriodRecord => !!p && pick(p) > 0)
  if (entered.length === 0) return { value: null, note: 'Not entered' }
  const value = entered.reduce((sum, p) => sum + pick(p), 0)
  return entered.length < months.length
    ? { value, note: `Entered for ${entered.length} of ${months.length} months` }
    : { value }
}

async function collectRaw(
  role: Role,
  range: DateRange,
  periodsById: Map<string, PeriodRecord>,
  sources: Sources,
): Promise<Raw> {
  const raw: Raw = {}
  const months = monthIdsInRange(range)

  if (role === 'ceo') {
    raw.investment = sumManual(periodsById, months, (p) => Number(p.investment) || 0)
  } else {
    raw.mediaSpend = sumManual(periodsById, months, (p) => {
      const spend = (p.mediaSpend as { googleAds?: number; linkedin?: number } | undefined) || {}
      return (Number(spend.googleAds) || 0) + (Number(spend.linkedin) || 0)
    })
  }
  raw.linkedinReach = sumManual(periodsById, months, (p) => {
    const reach = (p.reach as { rickLinkedInReach?: number; zaneLinkedInReach?: number } | undefined) || {}
    return (Number(reach.rickLinkedInReach) || 0) + (Number(reach.zaneLinkedInReach) || 0)
  })

  const tasks: Promise<void>[] = []

  if (sources.hubspot) {
    tasks.push(
      (async () => {
        // One search per month keeps each under HubSpot's 100-result page.
        const chunks = await Promise.all(splitRangeByMonth(range).map((chunk) => hubspotService.getQualifiedLeads(chunk)))
        const truncated = chunks.some((c) => c.truncated)
        const leads = chunks.flatMap((c) => c.qualified)
        const note = truncated ? 'May be understated (HubSpot search limit)' : undefined
        raw.qualifiedLeads = { value: leads.length, note }
        raw.becameClient = { value: leads.filter((l) => l.outcome === 'Became client').length, note }
      })().catch(() => {
        raw.qualifiedLeads = { value: null, note: 'Unavailable' }
        raw.becameClient = { value: null, note: 'Unavailable' }
      }),
      hubspotService
        .getContactFormSubmissions(range)
        .then((r) => {
          raw.contactFormSubmissions = r.unavailableReason ? { value: null, note: 'Unavailable' } : { value: r.totalSubmissions }
        })
        .catch(() => {
          raw.contactFormSubmissions = { value: null, note: 'Unavailable' }
        }),
      hubspotService
        .getSocialContacts(range)
        .then((r) => {
          // `totalSocialContacts` is HubSpot's true total, not the page size.
          raw.socialContacts = { value: r.summary.totalSocialContacts }
        })
        .catch(() => {
          raw.socialContacts = { value: null, note: 'Unavailable' }
        }),
    )
  }

  if (sources.gaPropertyId) {
    tasks.push(
      googleAnalyticsService
        .getUserTotals(sources.gaPropertyId, { startDate: range.from, endDate: range.to })
        .then((r) => {
          raw.websiteActiveUsers = { value: r.activeUsers }
          raw.websiteNewUsers = { value: r.newUsers }
        })
        .catch(() => {
          raw.websiteActiveUsers = { value: null, note: 'Unavailable' }
          raw.websiteNewUsers = { value: null, note: 'Unavailable' }
        }),
    )
  }

  if (sources.ads) {
    const { datasetId, campaignStatsTable, campaignTable } = sources.ads
    tasks.push(
      googleAdsService
        .getCampaignStats(datasetId, campaignStatsTable, campaignTable, range)
        .then(({ campaigns }) => {
          raw.adsSpend = { value: campaigns.reduce((s, c) => s + c.cost, 0) }
          raw.adsClicks = { value: campaigns.reduce((s, c) => s + c.clicks, 0) }
          raw.adsConversions = { value: campaigns.reduce((s, c) => s + c.conversions, 0) }
        })
        .catch(() => {
          raw.adsSpend = { value: null, note: 'Unavailable' }
          raw.adsClicks = { value: null, note: 'Unavailable' }
          raw.adsConversions = { value: null, note: 'Unavailable' }
        }),
    )
  }

  await Promise.all(tasks)

  const spend = role === 'ceo' ? raw.investment : raw.mediaSpend
  const leads = raw.qualifiedLeads?.value
  raw.costPerLead =
    spend?.value != null && leads != null && leads > 0
      ? { value: spend.value / leads, note: spend.note }
      : { value: null, note: leads === 0 ? 'No qualified leads' : spend?.note ?? 'Unavailable' }

  return raw
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

function formatValue(value: number, unit: MetricUnit): string {
  return unit === 'usd' ? usd.format(value) : count.format(value)
}

function toQuarterValue(entry: { value: number | null; note?: string } | undefined, unit: MetricUnit): QuarterValue {
  if (!entry || entry.value == null) return { value: null, display: '—', note: entry?.note ?? 'Unavailable' }
  return { value: entry.value, display: formatValue(entry.value, unit), ...(entry.note ? { note: entry.note } : {}) }
}

function computeChange(current: number | null, baseline: number | null, unit: MetricUnit, polarity: MetricPolarity): MetricChange | null {
  if (current == null || baseline == null) return null
  // Compare at display precision, so "$355 vs $355" never reads as a change.
  const abs = Math.round(current) - Math.round(baseline)
  const pct = baseline === 0 ? null : ((current - baseline) / Math.abs(baseline)) * 100
  const roundedPct = pct == null ? null : Math.abs(pct) < 1 && pct !== 0 ? Math.round(pct * 10) / 10 : Math.round(pct)
  const direction = abs === 0 ? 'flat' : abs > 0 ? 'up' : 'down'
  const good = polarity === 'neutral' || direction === 'flat' ? null : (direction === 'up') === (polarity === 'upIsGood')
  const sign = abs > 0 ? '+' : abs < 0 ? '−' : ''
  const display =
    roundedPct != null
      ? `${sign}${Math.abs(roundedPct)}%`
      : `${sign}${formatValue(Math.abs(abs), unit)}`
  return { abs, pct: roundedPct, direction, good, display }
}

function hashInputs(periodsById: Map<string, PeriodRecord>, months: string[], outcomesKey: string): string {
  const relevant = months.map((m) => periodsById.get(m) ?? null)
  return createHash('sha1').update(JSON.stringify({ relevant, outcomesKey })).digest('hex')
}

export async function buildQuarterFacts({
  uid,
  role,
  year,
  periods,
  outcomesKey,
  cache,
}: {
  uid: string
  role: Role
  year: number
  periods: PeriodRecord[]
  /** Changes whenever any lead outcome changes (see service.ts). */
  outcomesKey: string
  /** Raw figures from the last generation, reused for unchanged complete quarters. */
  cache: RawQuarterCache
}): Promise<{ facts: QuarterFacts; rawCache: RawQuarterCache }> {
  const today = todayIso()
  const periodsById = new Map(periods.map((p) => [p.id, p]))
  const sources = await resolveSources(uid)
  const defs = metricDefs(role).filter(
    (d) => (d.source !== 'hubspot' || sources.hubspot) && (d.source !== 'ga' || sources.gaPropertyId) && (d.source !== 'ads' || sources.ads),
  )

  const quarters: QuarterInfo[] = [1, 2, 3, 4].map((q) => quarterInfo(year, q, today))
  const started = quarters.filter((q) => q.status !== 'notStarted')
  const focusIndex = quarters.findIndex((q) => q.status === 'inProgress')
  const focus = focusIndex >= 0 ? quarters[focusIndex] : started[started.length - 1] ?? quarters[0]
  const focusQuarter = Number(focus.key.slice(-1))

  // Baseline: the previous quarter — in full if the focus quarter is
  // complete, or its same elapsed days if the focus quarter is in progress.
  const prev = previousQuarter(year, focusQuarter)
  const prevRange = quarterRange(prev.year, prev.quarter)
  const baselineRange = focus.status === 'inProgress' ? sameElapsedWindow(focus, prevRange) : { ...prevRange, days: 0 }
  const prevLabel = `Q${prev.quarter} ${prev.year}`
  const comparedTo = prevLabel
  const comparedToDetail =
    focus.status === 'inProgress'
      ? `the first ${baselineRange.days} days of ${prevLabel}, to match the ${baselineRange.days} days of ${focus.label} so far (monthly entries compare month for month)`
      : `all of ${prevLabel}`

  const rawCache: RawQuarterCache = {}
  async function rawFor(key: string, range: DateRange, frozen: boolean): Promise<Raw> {
    const hash = hashInputs(periodsById, monthIdsInRange(range), outcomesKey)
    const cached = cache[key]
    const raw = frozen && cached?.hash === hash ? cached.raw : await collectRaw(role, range, periodsById, sources)
    if (frozen) rawCache[key] = { hash, raw }
    return raw
  }

  const rawByQuarter = await Promise.all(
    quarters.map((q) => (q.status === 'notStarted' ? Promise.resolve(null) : rawFor(q.key, q, q.status === 'complete'))),
  )
  const baselineKey = `baseline:${baselineRange.from}:${baselineRange.to}`
  const sameYearPrev = quarters.find((q) => q.from === baselineRange.from && q.to === baselineRange.to && q.status === 'complete')
  const baselineRaw = sameYearPrev
    ? rawByQuarter[quarters.indexOf(sameYearPrev)]
    : await rawFor(baselineKey, baselineRange, today > baselineRange.to)

  const metrics: MetricFacts[] = defs.map((def) => {
    const values = quarters.map((q, i) =>
      q.status === 'notStarted' ? { value: null, display: 'Not started' } : toQuarterValue(rawByQuarter[i]?.[def.key], def.unit),
    )
    const current = values[quarters.indexOf(focus)]
    const baseline = toQuarterValue(baselineRaw?.[def.key], def.unit)
    return {
      key: def.key,
      label: def.label,
      unit: def.unit,
      kind: def.kind,
      polarity: def.polarity,
      values,
      change: computeChange(current.value, baseline.value, def.unit, def.polarity),
      baseline,
    }
  })

  return {
    facts: {
      role,
      year,
      asOf: today,
      quarters,
      focus: {
        key: focus.key,
        label: focus.label,
        toDate: focus.status === 'inProgress',
        comparedTo,
        comparedToDetail,
      },
      metrics,
      unavailable: sources.unavailable,
    },
    rawCache,
  }
}
