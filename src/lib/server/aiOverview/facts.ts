// Builds the AI overview's `QuarterFacts` — every number the Overview page's
// quarter comparison (or monthly overview) shows and the model narrates. Deliberately plain code:
// the model is never asked to add, subtract or compare anything itself.
import { createHash } from 'node:crypto'
import type {
  MetricFacts,
  MetricKey,
  MetricKind,
  MetricPolarity,
  MetricUnit,
  OverviewGranularity,
  QuarterFacts,
  QuarterInfo,
  QuarterValue,
} from '@/lib/aiOverview/types'
import type { PeriodRecord } from '../firestore/periods.repo'
import * as integrationsRepo from '../firestore/integrations.repo'
import * as hubspotService from '../hubspot/hubspot.service'
import * as googleAnalyticsService from '../google-analytics/googleAnalytics.service'
import * as googleAdsService from '../google-ads/googleAds.service'
import { coverageOf, partialCoverageNote, type Coverage } from '../google-ads/coverage'
import type { LinkedInImport } from '../linkedin/parseImport'
import { postStatsInRange, sumDailyInRange, type DailyRow, type PostRow } from '@/lib/linkedinDaily'
import {
  monthFocus,
  monthIdsInRange,
  monthInfo,
  pendingQuarter,
  previousQuarter,
  quarterInfo,
  quarterRange,
  sameElapsedWindow,
  splitRangeByMonth,
  todayIso,
  type DateRange,
} from '../quarters'
import { amountEntered } from '../metrics'
import { compareMetric } from '@/lib/compare'
import { monthRangeFromId, previousPeriodId } from '@/lib/monthRange'
import { HISTORY_START, TRACKING_START } from '@/lib/overviewPeriods'
import { countLeads } from '../leadFunnel.service'

// Every source failure below is logged before it becomes a "—" in the
// table, so a missing figure can always be traced to its cause.
function logFailure(source: string, range: DateRange) {
  return (err: unknown) => {
    console.error(`AI overview: ${source} failed for ${range.from}..${range.to}`, err instanceof Error ? err.message : err)
  }
}

type Raw = Partial<Record<MetricKey, { value: number | null; note?: string }>>

// What one quarter's raw figures were computed from, so a complete
// quarter's figures can be reused (frozen) until its inputs change.
export type RawQuarterCache = Record<string, { hash: string; raw: Raw }>

type Sources = {
  gaPropertyId: string | null
  hubspot: boolean
  ads: Awaited<ReturnType<typeof googleAdsService.getDiscoveredTables>> | null
  /** The days the BigQuery export holds; spend outside them is unknown, not zero. */
  adsCoverage: Coverage | null
  /** Daily rows from each uploaded LinkedIn Page Analytics export, plus the content export's posts. */
  linkedin: { followers?: DailyRow[]; visitors?: DailyRow[]; content?: DailyRow[]; posts?: PostRow[] }
  unavailable: string[]
}

type MetricDef = {
  key: MetricKey
  label: string
  unit: MetricUnit
  kind: MetricKind
  polarity: MetricPolarity
  source: 'periods' | 'hubspot' | 'ga' | 'ads' | 'computed' | 'linkedinFollowers' | 'linkedinVisitors' | 'linkedinContent'
  /** Shown beside the metric and given to the AI, for figures that need explaining. */
  definition?: string
}

// How leads are counted (see leadFunnel.service.ts), and why qualified
// leads are the number that matters.
const LEAD_DEFINITION =
  'An inbound enquiry with a name and an email or phone number (website form, Zoom webinar sign-up, ads), not a Ducere Portal record, an imported list or one marked "Not a lead".'
const QUALIFIED_LEAD_DEFINITION =
  'A lead an advisor marked Qualified or Became client, or that is a Prospect or Client in the Ducere Portal: someone worth a conversation, unlike raw form fills.'

// Order here is the order the comparison table shows. Both spend figures
// are shown, matching GET /overview's single shared view.
const METRIC_DEFS: MetricDef[] = [
  { key: 'investment', label: 'Total investment', unit: 'usd', kind: 'manual', polarity: 'neutral', source: 'periods' },
  { key: 'mediaSpend', label: 'Media spend', unit: 'usd', kind: 'computed', polarity: 'neutral', source: 'computed' },
  { key: 'leads', label: 'Leads', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot', definition: LEAD_DEFINITION },
  { key: 'qualifiedLeads', label: 'Qualified leads', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot', definition: QUALIFIED_LEAD_DEFINITION },
  { key: 'costPerLead', label: 'Cost per qualified lead, all in', unit: 'usd', kind: 'computed', polarity: 'downIsGood', source: 'computed' },
  { key: 'mediaCostPerLead', label: 'Cost per qualified lead, media only', unit: 'usd', kind: 'computed', polarity: 'downIsGood', source: 'computed' },
  { key: 'becameClient', label: 'Became client', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot' },
  { key: 'websiteActiveUsers', label: 'Website active users', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ga' },
  { key: 'websiteNewUsers', label: 'Website new users', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ga' },
  // Included in the active users above; see botTraffic.ts for how it's judged.
  { key: 'websiteLikelyBotUsers', label: 'Website users that look like bots', unit: 'count', kind: 'live', polarity: 'downIsGood', source: 'ga' },
  { key: 'contactFormSubmissions', label: 'Contact form submissions', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'hubspot' },
  // LinkedIn's export has new followers per day, not the running follower
  // total, so the quarter figure is followers gained.
  { key: 'linkedinNewFollowers', label: 'LinkedIn new followers', unit: 'count', kind: 'imported', polarity: 'upIsGood', source: 'linkedinFollowers' },
  { key: 'linkedinPageViews', label: 'LinkedIn page views', unit: 'count', kind: 'imported', polarity: 'upIsGood', source: 'linkedinVisitors' },
  { key: 'linkedinImpressions', label: 'LinkedIn post impressions', unit: 'count', kind: 'imported', polarity: 'upIsGood', source: 'linkedinContent' },
  { key: 'linkedinPosts', label: 'LinkedIn posts published', unit: 'count', kind: 'imported', polarity: 'upIsGood', source: 'linkedinContent' },
  // Per post, over the posts published in the quarter (each post's own figures).
  { key: 'linkedinImpressionsPerPost', label: 'Impressions per post', unit: 'count', kind: 'imported', polarity: 'upIsGood', source: 'linkedinContent' },
  {
    key: 'linkedinEngagementRate',
    label: 'LinkedIn engagement rate',
    unit: 'percent',
    kind: 'imported',
    polarity: 'upIsGood',
    source: 'linkedinContent',
    definition: 'Likes, comments and reposts per impression, on posts published in the period.',
  },
  { key: 'adsSpend', label: 'Google Ads spend', unit: 'usd', kind: 'live', polarity: 'neutral', source: 'ads' },
  { key: 'adsClicks', label: 'Google Ads clicks', unit: 'count', kind: 'live', polarity: 'upIsGood', source: 'ads' },
  { key: 'adsClickThroughRate', label: 'Google Ads click-through rate', unit: 'percent', kind: 'live', polarity: 'upIsGood', source: 'ads' },
]

async function resolveSources(uid: string, linkedinImports: Record<string, LinkedInImport>): Promise<Sources> {
  const unavailable: string[] = []

  const dailyOf = (kind: 'followers' | 'visitors' | 'content') => {
    const imported = linkedinImports[kind]
    return imported && 'daily' in imported ? (imported.daily as DailyRow[]) : undefined
  }
  const content = linkedinImports.content
  const linkedin = {
    followers: dailyOf('followers'),
    visitors: dailyOf('visitors'),
    content: dailyOf('content'),
    posts: content && 'posts' in content ? (content.posts as PostRow[]) : undefined,
  }
  if (!linkedin.followers && !linkedin.visitors && !linkedin.content) {
    unavailable.push('No LinkedIn exports have been imported, so LinkedIn figures are left out.')
  }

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
  const adsCoverage = ads ? await googleAdsService.getSpendCoverage().catch(() => null) : null

  return { gaPropertyId, hubspot, ads, adsCoverage, linkedin, unavailable }
}

function mentionsAdsCoverage(value: QuarterValue): boolean {
  return /Google Ads (data|figure)/.test(value.note ?? '')
}

// Counts below this on both sides (e.g. 0 against 2 leads) swing by ±100%
// on a single lead, so they're kept out of the narrative.
const MIN_COMPARABLE_COUNT = 3

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })

function missingMonths(periodsById: Map<string, PeriodRecord>, months: string[], entered: (p: PeriodRecord) => boolean): string[] {
  return months
    .filter((m) => {
      const period = periodsById.get(m)
      return !period || !entered(period)
    })
    .map((m) => monthLabel.format(new Date(`${m}-01T00:00:00Z`)))
}

// A month counts as entered when the field was saved, or when an older
// document already holds a non-zero amount from before that flag existed.
function sumEntered(
  periodsById: Map<string, PeriodRecord>,
  months: string[],
  read: (period: PeriodRecord) => { amount: number; entered: boolean },
): { value: number | null; note?: string } {
  const present = months.map((m) => periodsById.get(m)).filter((p): p is PeriodRecord => !!p)
  const entered = present.filter((p) => read(p).entered)
  if (entered.length === 0) return { value: null, note: 'Not entered' }
  const value = entered.reduce((sum, p) => sum + read(p).amount, 0)
  return entered.length < months.length
    ? { value, note: `Entered for ${entered.length} of ${months.length} months` }
    : { value }
}

async function collectRaw(
  range: DateRange,
  periodsById: Map<string, PeriodRecord>,
  sources: Sources,
): Promise<Raw> {
  const raw: Raw = {}
  const months = monthIdsInRange(range)

  raw.investment = sumEntered(periodsById, months, (p) => ({
    amount: Number(p.investment) || 0,
    entered: amountEntered(p.investment, p.investmentSet),
  }))
  const storedSpend = (p: PeriodRecord) =>
    (p.mediaSpend as { googleAds?: number; linkedin?: number } | undefined) || {}
  const linkedinSpend = sumEntered(periodsById, months, (p) => ({
    amount: Number(storedSpend(p).linkedin) || 0,
    entered: amountEntered(storedSpend(p).linkedin, p.linkedinSet),
  }))
  const manualGoogleAdsSpend = sumEntered(periodsById, months, (p) => ({
    amount: Number(storedSpend(p).googleAds) || 0,
    entered: amountEntered(storedSpend(p).googleAds, p.googleAdsSet),
  }))

  // Keys are the camelCased LinkedIn export columns (see parseImport.ts),
  // the same ones the Social page sums.
  if (sources.linkedin.followers) raw.linkedinNewFollowers = sumDailyInRange(sources.linkedin.followers, 'totalFollowers', range)
  if (sources.linkedin.visitors) raw.linkedinPageViews = sumDailyInRange(sources.linkedin.visitors, 'totalPageViewsTotal', range)
  if (sources.linkedin.content) {
    raw.linkedinImpressions = sumDailyInRange(sources.linkedin.content, 'impressionsTotal', range)
    const postStats = postStatsInRange(sources.linkedin.posts, sources.linkedin.content, range)
    raw.linkedinPosts = postStats.posts
    raw.linkedinImpressionsPerPost = postStats.impressionsPerPost
    raw.linkedinEngagementRate = postStats.engagementRate
  }

  const tasks: Promise<void>[] = []

  if (sources.hubspot) {
    tasks.push(
      (async () => {
        // Counted as the Overview's lead funnel counts them. Leads go back to
        // the first one; qualified and clients only from when advisor review began.
        const all = range.from < HISTORY_START ? { from: HISTORY_START, to: range.to } : range
        raw.leads = all.from > all.to ? { value: null, note: 'Before the first lead in HubSpot' } : { value: (await countLeads(all)).leads }
        if (range.to < TRACKING_START) {
          const note = 'Review began September 2026'
          raw.qualifiedLeads = { value: null, note }
          raw.becameClient = { value: null, note }
          return
        }
        const reviewed = range.from < TRACKING_START ? { from: TRACKING_START, to: range.to } : range
        const note = reviewed !== range ? 'From September 2026, when review began' : undefined
        const counted = await countLeads(reviewed)
        raw.qualifiedLeads = { value: counted.qualified, note }
        raw.becameClient = { value: counted.becameClient, note }
      })().catch((err) => {
        logFailure('HubSpot leads', range)(err)
        raw.leads = { value: null, note: 'Unavailable' }
        raw.qualifiedLeads = { value: null, note: 'Unavailable' }
        raw.becameClient = { value: null, note: 'Unavailable' }
      }),
      hubspotService
        .getContactFormSubmissions(range)
        .then((r) => {
          raw.contactFormSubmissions = r.unavailableReason ? { value: null, note: 'Unavailable' } : { value: r.totalSubmissions }
        })
        .catch((err) => {
          logFailure('HubSpot contact forms', range)(err)
          raw.contactFormSubmissions = { value: null, note: 'Unavailable' }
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
        .catch((err) => {
          logFailure('GA4 user totals', range)(err)
          raw.websiteActiveUsers = { value: null, note: 'Unavailable' }
          raw.websiteNewUsers = { value: null, note: 'Unavailable' }
        }),
      // Users from data-centre towns or never-engaging traffic, across the
      // top 100 cities (where crawler traffic concentrates).
      googleAnalyticsService
        .getUsersByCity(sources.gaPropertyId, { startDate: range.from, endDate: range.to }, 100)
        .then((cities) => {
          raw.websiteLikelyBotUsers = {
            value: cities.filter((c) => c.likelyBot).reduce((sum, c) => sum + c.activeUsers, 0),
          }
        })
        .catch((err) => {
          logFailure('GA4 users by city', range)(err)
          raw.websiteLikelyBotUsers = { value: null, note: 'Unavailable' }
        }),
    )
  }

  const covered = coverageOf(range, sources.adsCoverage)
  // Google Ads months with no figure at all (no export data, nothing entered).
  let googleMissingMonths: string[] = []
  if (sources.ads) {
    const { datasetId, campaignStatsTable } = sources.ads
    const coverage = sources.adsCoverage

    // Spend, clicks and click-through rate are built month by month: the
    // export where it covers the whole month, otherwise monthly figures
    // entered by hand (e.g. imported from a Google Ads report), otherwise
    // whatever part the export has, flagged.
    tasks.push(
      (async () => {
        const daily = covered === 'none' ? [] : await googleAdsService.getDailySpend(datasetId, campaignStatsTable, range)
        const exportByMonth = new Map<string, { cost: number; clicks: number; impressions: number }>()
        for (const day of daily) {
          const month = exportByMonth.get(day.date.slice(0, 7)) ?? { cost: 0, clicks: 0, impressions: 0 }
          month.cost += day.cost
          month.clicks += day.clicks
          month.impressions += day.impressions
          exportByMonth.set(day.date.slice(0, 7), month)
        }
        let total = 0
        let known = 0
        // Clicks and click-through rate need those figures for every month.
        let clicks = 0
        let impressions = 0
        let clicksKnown = true
        const partialMonths: string[] = []
        const missing: string[] = []
        for (const monthRange of splitRangeByMonth(range)) {
          const monthId = monthRange.from.slice(0, 7)
          const monthCovered = coverageOf(monthRange, coverage)
          const period = periodsById.get(monthId)
          const manual = period && amountEntered(storedSpend(period).googleAds, period.googleAdsSet)
          const fromExport = exportByMonth.get(monthId) ?? { cost: 0, clicks: 0, impressions: 0 }
          if (monthCovered === 'all') {
            total += fromExport.cost
            clicks += fromExport.clicks
            impressions += fromExport.impressions
          } else if (manual) {
            total += Number(storedSpend(period).googleAds) || 0
            if (typeof period.googleAdsClicks === 'number' && typeof period.googleAdsImpressions === 'number') {
              clicks += period.googleAdsClicks
              impressions += period.googleAdsImpressions
            } else {
              clicksKnown = false
            }
          } else if (monthCovered === 'part') {
            total += fromExport.cost
            clicks += fromExport.clicks
            impressions += fromExport.impressions
            partialMonths.push(monthId)
          } else {
            missing.push(monthLabel.format(new Date(`${monthId}-01T00:00:00Z`)))
            continue
          }
          known += 1
        }
        googleMissingMonths = missing
        const notes = [
          ...(partialMonths.length > 0 && coverage ? [partialCoverageNote(coverage)] : []),
          ...(missing.length > 0 ? [`No Google Ads figure for ${missing.join(', ')}`] : []),
        ]
        raw.adsSpend = known === 0 ? { value: null, note: notes.join('. ') } : { value: total, ...(notes.length ? { note: notes.join('. ') } : {}) }
        const noteFields = notes.length ? { note: notes.join('. ') } : {}
        if (known === 0 || !clicksKnown) {
          const note = notes.join('. ') || 'Clicks not entered'
          raw.adsClicks = { value: null, note }
          raw.adsClickThroughRate = { value: null, note }
        } else {
          raw.adsClicks = { value: clicks, ...noteFields }
          raw.adsClickThroughRate =
            impressions > 0 ? { value: (clicks / impressions) * 100, ...noteFields } : { value: null, note: 'No impressions' }
        }
      })().catch((err) => {
        logFailure('Google Ads daily spend', range)(err)
        raw.adsSpend = { value: null, note: 'Unavailable' }
        raw.adsClicks = { value: null, note: 'Unavailable' }
        raw.adsClickThroughRate = { value: null, note: 'Unavailable' }
      }),
    )
  }

  await Promise.all(tasks)

  // Media spend = LinkedIn Ads (manual) + Google Ads (the month-by-month
  // figure above, or the manual one when Google Ads isn't set up). A missing
  // side is named rather than treated as a silent zero — the same rule as
  // GET /overview.
  const googleSpend = sources.ads ? raw.adsSpend ?? { value: null, note: 'Unavailable' } : manualGoogleAdsSpend
  const notes: string[] = []
  if (googleSpend.value == null) {
    notes.push(googleSpend.note === 'Unavailable' ? 'Google Ads spend unavailable' : googleSpend.note || 'Google Ads spend not entered')
  } else if (googleSpend.note) {
    notes.push(googleSpend.note)
  }
  if (linkedinSpend.value == null) notes.push('LinkedIn Ads spend not entered')
  else if (linkedinSpend.note) notes.push(linkedinSpend.note)
  raw.mediaSpend =
    googleSpend.value == null && linkedinSpend.value == null
      ? { value: null, note: notes.join('. ') }
      : {
          value: (googleSpend.value ?? 0) + (linkedinSpend.value ?? 0),
          ...(notes.length > 0 ? { note: notes.join('. ') } : {}),
        }

  // A cost per lead from a partly entered spend (say October's investment
  // isn't in yet) would look like a sudden drop, so it waits for the inputs.
  const awaiting = (missing: string[]) =>
    missing.length > 0 ? { value: null, note: `Awaiting ${missing.join(', ')} inputs` } : null
  const missingInvestment = missingMonths(periodsById, months, (p) => amountEntered(p.investment, p.investmentSet))
  const missingLinkedin = missingMonths(periodsById, months, (p) => amountEntered(storedSpend(p).linkedin, p.linkedinSet))
  const missingGoogle = sources.ads
    ? googleMissingMonths
    : missingMonths(periodsById, months, (p) => amountEntered(storedSpend(p).googleAds, p.googleAdsSet))
  const missingMedia = [...new Set([...missingLinkedin, ...missingGoogle])]

  const leads = raw.qualifiedLeads?.value
  const perLead = (spend: { value: number | null; note?: string } | undefined, missing: string[]) =>
    awaiting(spend?.value == null ? [] : missing) ??
    (spend?.value != null && leads != null && leads > 0
      ? { value: spend.value / leads, note: spend.note }
      : { value: null, note: leads === 0 ? 'No qualified leads' : spend?.note ?? 'Unavailable' })
  raw.costPerLead = perLead(raw.investment, missingInvestment)
  raw.mediaCostPerLead = perLead(raw.mediaSpend, missingMedia)

  return raw
}

function hasFailures(raw: Raw): boolean {
  return Object.values(raw).some((entry) => entry?.note === 'Unavailable')
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const usdCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
const ratio = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

function formatValue(value: number, unit: MetricUnit): string {
  if (unit === 'percent') return `${value.toFixed(1)}%`
  if (unit === 'usdCents') return usdCents.format(value)
  if (unit === 'ratio') return ratio.format(value)
  return unit === 'usd' ? usd.format(value) : count.format(value)
}

// Ratios worked out from the metrics, so the AI can explain changes with
// them ("forms per 1,000 visitors rose: the site converts better") rather
// than pairing two raw totals. Computed here, never by the model, and not
// shown as table rows.
const DERIVED_DEFS: Array<{
  key: MetricKey
  label: string
  unit: MetricUnit
  polarity: MetricPolarity
  from: [MetricKey, MetricKey]
  calc: (top: number, bottom: number) => number | null
  definition: string
}> = [
  {
    key: 'websiteFormsPer1kVisitors',
    label: 'Contact forms per 1,000 website visitors',
    unit: 'ratio',
    polarity: 'upIsGood',
    from: ['contactFormSubmissions', 'websiteActiveUsers'],
    calc: (forms, users) => (users > 0 ? (forms / users) * 1000 : null),
    definition: 'How well the website turns visitors into enquiries, whatever the traffic level.',
  },
  {
    key: 'adsCostPerClick',
    label: 'Google Ads cost per click',
    unit: 'usdCents',
    polarity: 'downIsGood',
    from: ['adsSpend', 'adsClicks'],
    calc: (spend, clicks) => (clicks > 0 ? spend / clicks : null),
    definition: 'What each ad click cost: how efficiently ad money bought visits.',
  },
  {
    key: 'websiteBotShare',
    label: 'Share of website users that look like bots',
    unit: 'percent',
    polarity: 'downIsGood',
    from: ['websiteLikelyBotUsers', 'websiteActiveUsers'],
    calc: (bots, users) => (users > 0 ? (bots / users) * 100 : null),
    definition: 'How much of the website user count is likely crawlers rather than people.',
  },
]

// The derived ratios for every quarter and the baseline, from metrics
// already built. A ratio of incomplete figures carries their notes.
function deriveMetrics(metrics: MetricFacts[], focusIndex: number): MetricFacts[] {
  const byKey = new Map(metrics.map((m) => [m.key, m]))
  return DERIVED_DEFS.flatMap((def): MetricFacts[] => {
    const top = byKey.get(def.from[0])
    const bottom = byKey.get(def.from[1])
    if (!top || !bottom) return []
    const combine = (a: QuarterValue | null, b: QuarterValue | null): QuarterValue => {
      const value = a?.value != null && b?.value != null ? def.calc(a.value, b.value) : null
      const note = [a?.note, b?.note].filter((n): n is string => !!n && n !== 'Not started').join('. ')
      if (value == null) return { value: null, display: '—', note: note || 'Not enough data' }
      return { value, display: formatValue(value, def.unit), ...(note ? { note } : {}) }
    }
    const values = top.values.map((value, i) => combine(value, bottom.values[i]))
    const baseline = combine(top.baseline, bottom.baseline)
    const current = values[focusIndex]
    const comparable = top.change != null && bottom.change != null
    return [
      {
        key: def.key,
        label: def.label,
        unit: def.unit,
        kind: 'computed',
        polarity: def.polarity,
        values,
        baseline,
        change: comparable ? compareMetric(current.value, baseline.value, def.unit, def.polarity) : null,
        definition: def.definition,
        derived: true,
      },
    ]
  })
}

function toQuarterValue(entry: { value: number | null; note?: string } | undefined, unit: MetricUnit): QuarterValue {
  if (!entry || entry.value == null) return { value: null, display: '—', note: entry?.note ?? 'Unavailable' }
  return { value: entry.value, display: formatValue(entry.value, unit), ...(entry.note ? { note: entry.note } : {}) }
}

function dayCount(days: number): string {
  return days === 1 ? '1 day' : `${days} days`
}

// Bump when the way raw figures are computed changes, so quarters frozen
// under the old rules are recomputed.
const RAW_VERSION = 15

function hashInputs(periodsById: Map<string, PeriodRecord>, months: string[], inputsVersion: string): string {
  const relevant = months.map((m) => periodsById.get(m) ?? null)
  return createHash('sha1').update(JSON.stringify({ relevant, inputsVersion, RAW_VERSION })).digest('hex')
}

type BuildArgs = {
  uid: string
  periods: PeriodRecord[]
  linkedinImports: Record<string, LinkedInImport>
  /** Changes whenever a lead outcome changes or a LinkedIn export is re-uploaded (see service.ts). */
  inputsVersion: string
  /** Raw figures from the last generation, reused for unchanged complete periods. */
  cache: RawQuarterCache
}

// What's being compared: the columns (quarters of the year, or the previous
// and focus months), which one is the focus, and its baseline.
type FactsWindow = {
  granularity: OverviewGranularity
  year: number
  columns: QuarterInfo[]
  focus: QuarterInfo
  baselineRange: DateRange & { days: number }
  comparedTo: string
  comparedToDetail: string
  pending: { label: string; startsOn: string } | null
}

// `focusQuarter` picks the quarter described; by default the latest one with
// enough data.
export async function buildQuarterFacts({ year, focusQuarter: chosen, ...args }: BuildArgs & { year: number; focusQuarter?: number }) {
  const today = todayIso()
  const quarters: QuarterInfo[] = [1, 2, 3, 4].map((q) => quarterInfo(year, q, today))
  const started = quarters.filter((q) => q.status !== 'notStarted')
  const complete = quarters.filter((q) => q.status === 'complete')
  const inProgress = quarters.find((q) => q.status === 'inProgress')
  // Too early to compare the quarter in progress: stay on the last complete
  // one. (Early January is handled in service.ts by showing last year.)
  const pending = pendingQuarter(today)
  const tooEarly = !!inProgress && !!pending && inProgress.label === pending.label
  const latest =
    (tooEarly ? complete[complete.length - 1] : inProgress) ?? inProgress ?? started[started.length - 1] ?? quarters[0]
  const focus = chosen ? quarters[chosen - 1] : latest
  const focusQuarter = Number(focus.key.slice(-1))

  // Baseline: the previous quarter — in full if the focus quarter is
  // complete, or its same elapsed days if the focus quarter is in progress.
  const prev = previousQuarter(year, focusQuarter)
  const prevRange = quarterRange(prev.year, prev.quarter)
  const baselineRange = focus.status === 'inProgress' ? sameElapsedWindow(focus, prevRange) : { ...prevRange, days: 0 }
  const prevLabel = `Q${prev.quarter} ${prev.year}`

  return buildFacts(
    {
      granularity: 'quarter',
      year,
      columns: quarters,
      focus,
      baselineRange,
      comparedTo: prevLabel,
      comparedToDetail:
        focus.status === 'inProgress'
          ? `the first ${dayCount(baselineRange.days)} of ${prevLabel}, to match the ${dayCount(baselineRange.days)} of ${focus.label} so far (monthly entries compare month for month)`
          : `all of ${prevLabel}`,
      pending: pending && !chosen ? { label: pending.label, startsOn: pending.startsOn } : null,
    },
    args,
  )
}

// The monthly overview: the latest month with enough data against the one
// before it (see monthFocus).
export async function buildMonthFacts(args: BuildArgs, focusKey?: string) {
  const today = todayIso()
  // A chosen month ('2026-09') replaces the latest one; nothing is pending then.
  const { focus, previous, pending } = focusKey
    ? { focus: monthInfo(focusKey, today), previous: monthInfo(previousPeriodId(focusKey), today), pending: null }
    : monthFocus(today)
  const prevRange = { from: previous.from, to: monthRangeFromId(previous.key).to }
  const baselineRange = focus.status === 'inProgress' ? sameElapsedWindow(focus, prevRange) : { ...prevRange, days: 0 }

  return buildFacts(
    {
      granularity: 'month',
      year: Number(focus.key.slice(0, 4)),
      columns: [previous, focus],
      focus,
      baselineRange,
      comparedTo: previous.label,
      comparedToDetail:
        focus.status === 'inProgress'
          ? `the first ${dayCount(baselineRange.days)} of ${previous.label}, to match the ${dayCount(baselineRange.days)} of ${focus.label} so far (costs entered by hand compare whole months)`
          : `all of ${previous.label}`,
      pending,
    },
    args,
  )
}

async function buildFacts(
  window: FactsWindow,
  { uid, periods, linkedinImports, inputsVersion, cache }: BuildArgs,
): Promise<{ facts: QuarterFacts; rawCache: RawQuarterCache }> {
  const today = todayIso()
  const periodsById = new Map(periods.map((p) => [p.id, p]))
  const sources = await resolveSources(uid, linkedinImports)
  const defs = METRIC_DEFS.filter(
    (d) => (d.source !== 'hubspot' || sources.hubspot) && (d.source !== 'ga' || sources.gaPropertyId) && (d.source !== 'ads' || sources.ads) &&
      (d.source !== 'linkedinFollowers' || sources.linkedin.followers) &&
      (d.source !== 'linkedinVisitors' || sources.linkedin.visitors) &&
      (d.source !== 'linkedinContent' || sources.linkedin.content),
  )
  const { columns, focus, baselineRange } = window

  const rawCache: RawQuarterCache = {}
  async function rawFor(key: string, range: DateRange, frozen: boolean): Promise<Raw> {
    // A backfill moves where the export starts, which changes these figures.
    const hash = hashInputs(periodsById, monthIdsInRange(range), `${inputsVersion}|ads:${sources.adsCoverage?.from ?? ''}`)
    const cached = cache[key]
    const reusable = frozen && cached?.hash === hash && !hasFailures(cached.raw)
    const raw = reusable ? cached.raw : await collectRaw(range, periodsById, sources)
    // Never freeze a period with a failed source in it, or the failure
    // would be served until that period's inputs next change.
    if (frozen && !hasFailures(raw)) rawCache[key] = { hash, raw }
    return raw
  }

  const rawByColumn = await Promise.all(
    columns.map((c) => (c.status === 'notStarted' ? Promise.resolve(null) : rawFor(c.key, c, c.status === 'complete'))),
  )
  const baselineKey = `baseline:${baselineRange.from}:${baselineRange.to}`
  const sameAsColumn = columns.find((c) => c.from === baselineRange.from && c.to === baselineRange.to && c.status === 'complete')
  const baselineRaw = sameAsColumn
    ? rawByColumn[columns.indexOf(sameAsColumn)]
    : await rawFor(baselineKey, baselineRange, today > baselineRange.to)

  const metrics: MetricFacts[] = defs.map((def) => {
    const values = columns.map((c, i) =>
      c.status === 'notStarted' ? { value: null, display: 'Not started' } : toQuarterValue(rawByColumn[i]?.[def.key], def.unit),
    )
    const current = values[columns.indexOf(focus)]
    const baseline = toQuarterValue(baselineRaw?.[def.key], def.unit)
    const lowVolume =
      def.unit === 'count' && current.value != null && baseline.value != null &&
      Math.max(current.value, baseline.value) < MIN_COMPARABLE_COUNT
    return {
      key: def.key,
      label: def.label,
      unit: def.unit,
      kind: def.kind,
      polarity: def.polarity,
      values,
      // Partial Google Ads data on either side would make the change mostly
      // about missing days, so it isn't compared.
      change:
        mentionsAdsCoverage(current) || mentionsAdsCoverage(baseline)
          ? null
          : compareMetric(current.value, baseline.value, def.unit, def.polarity),
      baseline,
      ...(lowVolume ? { lowVolume } : {}),
      ...(def.definition ? { definition: def.definition } : {}),
    }
  })
  metrics.push(...deriveMetrics(metrics, columns.indexOf(focus)))

  return {
    facts: {
      granularity: window.granularity,
      year: window.year,
      asOf: today,
      quarters: columns,
      focus: {
        key: focus.key,
        label: focus.label,
        toDate: focus.status === 'inProgress',
        comparedTo: window.comparedTo,
        comparedToDetail: window.comparedToDetail,
        pending: window.pending,
      },
      metrics,
      unavailable: sources.unavailable,
    },
    rawCache,
  }
}
