// HubSpot listResources, sync, and the "Social" contacts feed — calls into
// ./client.ts. There's no per-user connect/disconnect flow: this app talks
// to a single HubSpot account via one account-wide Service Key
// (HUBSPOT_SERVICE_KEY, set at deploy time), not a credential each user
// pastes in.
import { createHubspotClient } from './client'
import { AppError } from '../AppError'
import * as leadOutcomesRepo from '../firestore/leadOutcomes.repo'
import { isLead, isQualifiedLead } from '@/lib/server/qualifiedLead'
import { leadSourceFromHubspot, NOT_A_LEAD, STILL_IN_PROGRESS, type LeadSource } from '@/lib/leadSources'
import { reportingToday } from '@/lib/monthRange'

// Whether the account-wide HubSpot connection is usable — checked by the
// metrics route in place of the old per-user Firestore `connected` flag.
export function isConfigured(): boolean {
  return Boolean(process.env.HUBSPOT_SERVICE_KEY)
}

// STUB: real HubSpot resource listing (campaigns/deals) is a further task.
export async function listResources() {
  return { todo: true, note: 'implement HubSpot campaigns/deals listing' }
}

// STUB: real HubSpot sync (campaigns/deals/ad spend -> costs/returns) is a
// further task.
export async function sync() {
  return { synced: 0, source: 'hubspot' }
}

// Formats a JS Date as the ISO calendar date ('YYYY-MM-DD'), using UTC so the
// result doesn't drift with the server's local timezone. Matches the same
// helper in server/google-analytics/googleAnalytics.service.ts.
function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

// HubSpot's CRM Search API max page size for /crm/v3/objects/{type}/search.
const SEARCH_PAGE_LIMIT = 100

// Fallback grouping label for contacts where HubSpot has no network name on
// file (hs_analytics_source_data_1 is free text and can be empty/null even
// when hs_analytics_source is SOCIAL_MEDIA).
const UNKNOWN_NETWORK_LABEL = 'Unknown'
const UNKNOWN_LIFECYCLE_LABEL = 'Unknown'
const FORM_PAGE_LIMIT = 50
const DEFAULT_CONTACT_FORM_NAME = 'Website Contact Us Form'

type SocialContact = {
  id: string
  name: string
  email: string | null
  network: string
  createdAt: string | null
  lifecycleStage: string | null
}

// Groups `items` by `keyFn(item)` and returns [{ <labelKey>: key, count },
// ...] sorted by count descending. Shared by the byNetwork/byLifecycleStage
// breakdowns below, which differ only in the label key name and how the
// grouping key is derived from a contact.
function countBy<T>(items: T[], keyFn: (item: T) => string, labelKey: string) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const key = keyFn(item)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([key, count]) => ({ [labelKey]: key, count }))
    .sort((a, b) => b.count - a.count)
}

function resolveRange({ from, to }: { from?: string; to?: string } = {}) {
  const today = new Date()
  const twentyEightDaysAgo = new Date(today)
  twentyEightDaysAgo.setUTCDate(twentyEightDaysAgo.getUTCDate() - 28)

  return {
    from: from || toIsoDate(twentyEightDaysAgo),
    to: to || toIsoDate(today),
  }
}

function monthIdFromMs(ms: number): string {
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function monthIdsBetween(from: string, to: string) {
  const [fromYear, fromMonth] = from.split('-').map(Number)
  const [toYear, toMonth] = to.split('-').map(Number)
  const result: string[] = []
  const cursor = new Date(Date.UTC(fromYear, fromMonth - 1, 1))
  const end = new Date(Date.UTC(toYear, toMonth - 1, 1))

  while (cursor <= end) {
    result.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`)
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
  }

  return result
}

type HubSpotForm = {
  id?: string
  guid?: string
  name?: string
}

async function findContactFormGuid() {
  if (process.env.HUBSPOT_CONTACT_FORM_GUID) {
    return {
      id: process.env.HUBSPOT_CONTACT_FORM_GUID,
      name: process.env.HUBSPOT_CONTACT_FORM_NAME || DEFAULT_CONTACT_FORM_NAME,
    }
  }

  const targetName = (process.env.HUBSPOT_CONTACT_FORM_NAME || DEFAULT_CONTACT_FORM_NAME).trim().toLowerCase()
  const client = createHubspotClient()
  let after: string | undefined
  const forms: HubSpotForm[] = []

  do {
    const response = await client.get('/marketing/forms/2026-09-beta', {
      params: { limit: 100, archived: false, formTypes: 'all', after },
    })
    forms.push(...((response.data.results || []) as HubSpotForm[]))
    after = response.data.paging?.next?.after
  } while (after)

  const exact = forms.find((form) => form.name?.trim().toLowerCase() === targetName)
  const fuzzy = forms.find((form) => form.name?.toLowerCase().includes(targetName))
  const form = exact || fuzzy
  const id = form?.id || form?.guid

  return id ? { id, name: form?.name || targetName } : null
}

type FormSubmission = {
  conversionId?: string
  submittedAt?: number
  pageUrl?: string
  values?: Array<{ name?: string; value?: string }>
}

function emailFromSubmission(submission: FormSubmission) {
  return submission.values?.find((value) => value.name?.toLowerCase() === 'email')?.value?.trim().toLowerCase() || null
}

export async function getContactFormSubmissions({ from, to }: { from?: string; to?: string } = {}) {
  const range = resolveRange({ from, to })
  const fromMs = Date.parse(`${range.from}T00:00:00.000Z`)
  const toMs = Date.parse(`${range.to}T23:59:59.999Z`)
  const form = await findContactFormGuid()

  if (!form) {
    return {
      range,
      form: null,
      totalSubmissions: 0,
      uniqueContacts: 0,
      byMonth: monthIdsBetween(range.from, range.to).map((month) => ({ month, submissions: 0 })),
      byDay: [],
      recentSubmissions: [],
      unavailableReason: `No HubSpot form found named "${process.env.HUBSPOT_CONTACT_FORM_NAME || DEFAULT_CONTACT_FORM_NAME}".`,
    }
  }

  const client = createHubspotClient()
  const byMonth = new Map(monthIdsBetween(range.from, range.to).map((month) => [month, 0]))
  // Pacific calendar day of each submission, so charts can group by day,
  // week or month to match the selected range.
  const byDay = new Map<string, number>()
  const uniqueEmails = new Set<string>()
  const recentSubmissions: Array<{ id: string; submittedAt: string; pageUrl: string | null; email: string | null }> = []
  let totalSubmissions = 0
  let after: string | undefined
  let reachedOlderSubmission = false

  do {
    const response = await client.get(`/form-integrations/v1/submissions/forms/${form.id}`, {
      params: { limit: FORM_PAGE_LIMIT, after },
    })
    const submissions = (response.data.results || []) as FormSubmission[]

    for (const submission of submissions) {
      const submittedAt = Number(submission.submittedAt)
      if (!Number.isFinite(submittedAt)) continue
      if (submittedAt < fromMs) {
        reachedOlderSubmission = true
        continue
      }
      if (submittedAt > toMs) continue

      totalSubmissions += 1
      const month = monthIdFromMs(submittedAt)
      byMonth.set(month, (byMonth.get(month) || 0) + 1)
      const day = reportingToday(new Date(submittedAt))
      byDay.set(day, (byDay.get(day) || 0) + 1)

      const email = emailFromSubmission(submission)
      if (email) uniqueEmails.add(email)
      if (recentSubmissions.length < 5) {
        recentSubmissions.push({
          id: submission.conversionId || `${submittedAt}-${recentSubmissions.length}`,
          submittedAt: new Date(submittedAt).toISOString(),
          pageUrl: submission.pageUrl || null,
          email,
        })
      }
    }

    after = response.data.paging?.next?.after
  } while (after && !reachedOlderSubmission)

  return {
    range,
    form: { id: form.id, name: form.name },
    totalSubmissions,
    uniqueContacts: uniqueEmails.size,
    byMonth: Array.from(byMonth.entries()).map(([month, submissions]) => ({ month, submissions })),
    byDay: Array.from(byDay.entries()).map(([date, submissions]) => ({ date, submissions })),
    recentSubmissions,
    unavailableReason: null,
  }
}

// Live "Social" page data: contacts whose original traffic source
// (hs_analytics_source) was SOCIAL_MEDIA, queried on demand via HubSpot's
// standard CRM Contacts Search API — NOT the deprecated Social Media API
// (frozen since 2023). hs_analytics_source_data_1 holds the specific network
// as free text (e.g. "Facebook", "LinkedIn") when HubSpot was able to
// determine it, so contacts are grouped by whatever string actually comes
// back rather than against an assumed enum.
export async function getSocialContacts({ from, to }: { from?: string; to?: string } = {}) {
  // Same date-range resolution approach as getWebsiteMetrics() in
  // googleAnalytics.service.ts: default to a trailing 28-day window computed
  // as real ISO dates up front (UTC), so the response always hands back
  // actual dates rather than a relative shorthand like GA4's '28daysAgo'.
  const { from: resolvedFrom, to: resolvedTo } = resolveRange({ from, to })

  // HubSpot's CRM Search API BETWEEN filter on a date property (createdate)
  // requires millisecond-epoch values, not ISO calendar dates, so the
  // resolved range is converted here — once, right before the request — for
  // the API call only. `resolvedTo` is treated as inclusive of the whole day
  // (through 23:59:59.999 UTC), matching how a human reading "Aug 1 - Aug 28"
  // would expect the end date to be included, not cut off at midnight.
  const fromMs = String(Date.parse(`${resolvedFrom}T00:00:00.000Z`))
  const toMs = String(Date.parse(`${resolvedTo}T23:59:59.999Z`))

  const client = createHubspotClient()
  const response = await client.post('/crm/v3/objects/contacts/search', {
    filterGroups: [
      {
        filters: [
          { propertyName: 'hs_analytics_source', operator: 'EQ', value: 'SOCIAL_MEDIA' },
          { propertyName: 'createdate', operator: 'BETWEEN', value: fromMs, highValue: toMs },
        ],
      },
    ],
    properties: ['email', 'firstname', 'lastname', 'hs_analytics_source_data_1', 'createdate', 'lifecyclestage'],
    sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
    limit: SEARCH_PAGE_LIMIT,
  })

  // `total` is HubSpot's true count of ALL matching contacts, independent of
  // `limit` — it is NOT the same as `results.length`, which is capped at the
  // page size requested above. Only `results` (up to `limit` contacts) is
  // actually fetched, so any breakdown derived from `results` below covers
  // just that page, not necessarily every matching contact.
  const total = response.data.total || 0
  const results = response.data.results || []

  const contacts: SocialContact[] = results.map(
    (result: { id: string; properties?: Record<string, string | null> }) => {
      const properties = result.properties || {}
      const fullName = [properties.firstname, properties.lastname].filter(Boolean).join(' ').trim()
      return {
        id: result.id,
        name: fullName || properties.email || 'Unknown',
        email: properties.email || null,
        network: properties.hs_analytics_source_data_1 || UNKNOWN_NETWORK_LABEL,
        // Already an ISO string from HubSpot — passed through as-is rather
        // than reparsed/reformatted here.
        createdAt: properties.createdate || null,
        lifecycleStage: properties.lifecyclestage || null,
      }
    },
  )

  const byNetwork = countBy(contacts, (contact) => contact.network, 'network')
  const byLifecycleStage = countBy(
    contacts,
    (contact) => contact.lifecycleStage || UNKNOWN_LIFECYCLE_LABEL,
    'stage',
  )

  // When there are more matching contacts than the single page fetched
  // above, byNetwork/byLifecycleStage are only accurate for that page, not
  // the true total — flagged explicitly here rather than silently presenting
  // a partial breakdown as complete.
  const truncated = total > results.length

  return {
    range: { from: resolvedFrom, to: resolvedTo },
    summary: {
      totalSocialContacts: total,
      byNetwork,
      byLifecycleStage,
    },
    contacts,
    truncated,
  }
}

export type QualifiedLead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  city: string | null
  createdAt: string | null
  source: string | null
  outcome: string
  outcomeUpdatedBy: string | null
  outcomeUpdatedAt: string | null
}

// Qualified-lead query for the Overview page: leads (see isLead — not
// synced records, not existing clients) created in the range, filtered to
// the (placeholder) geography bar plus complete
// phone/email — deliberately NOT filtered on asset band, since no HubSpot
// property captures "self-reported investable assets" yet (verified
// against this portal's live HubSpot data; see HANDOFF.md's own note that
// this bar is Rick's to set). Outcome is merged in from leadOutcomes.repo.ts
// (portal-owned, never written back to HubSpot).
export async function getQualifiedLeads({ from, to }: { from?: string; to?: string } = {}) {
  const today = new Date()
  const twentyEightDaysAgo = new Date(today)
  twentyEightDaysAgo.setUTCDate(twentyEightDaysAgo.getUTCDate() - 28)

  const resolvedFrom = from || toIsoDate(twentyEightDaysAgo)
  const resolvedTo = to || toIsoDate(today)

  const fromMs = String(Date.parse(`${resolvedFrom}T00:00:00.000Z`))
  const toMs = String(Date.parse(`${resolvedTo}T23:59:59.999Z`))

  const client = createHubspotClient()
  const response = await client.post('/crm/v3/objects/contacts/search', {
    filterGroups: [
      {
        filters: [
          { propertyName: 'createdate', operator: 'BETWEEN', value: fromMs, highValue: toMs },
          // Records synced in from Ducere's other systems aren't leads (see isLead).
          { propertyName: 'ducere_record_source', operator: 'NOT_HAS_PROPERTY' },
        ],
      },
    ],
    properties: [
      'email',
      'firstname',
      'lastname',
      'phone',
      'mobilephone',
      'city',
      'createdate',
      'lifecyclestage',
      'ducere_record_source',
      'hs_analytics_source_data_1',
      'hs_analytics_source_data_2',
    ],
    sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
    limit: SEARCH_PAGE_LIMIT,
  })

  const total = response.data.total || 0
  const results = response.data.results || []
  const outcomes = await leadOutcomesRepo.getAll()

  const allContacts = (
    results as Array<{ id: string; properties?: Record<string, string | null> }>
  ).filter((result) => {
    const p = result.properties || {}
    // An advisor marking it "Not a lead" takes it out of every count.
    if (outcomes[result.id]?.outcome === NOT_A_LEAD) return false
    return isLead({
      recordSource: p.ducere_record_source,
      lifecycleStage: p.lifecyclestage,
      name: [p.firstname, p.lastname].filter(Boolean).join(' '),
      email: p.email,
      phone: p.phone || p.mobilephone,
    })
  }).map((result) => {
    const p = result.properties || {}
    const fullName = [p.firstname, p.lastname].filter(Boolean).join(' ').trim()
    const outcome = outcomes[result.id]
    return {
      id: result.id,
      name: fullName || p.email || 'Unknown',
      email: p.email || null,
      phone: p.phone || p.mobilephone || null,
      city: p.city || null,
      createdAt: p.createdate || null,
      source: p.hs_analytics_source_data_2 || p.hs_analytics_source_data_1 || null,
      outcome: outcome?.outcome || leadOutcomesRepo.DEFAULT_OUTCOME,
      outcomeUpdatedBy: outcome?.outcomeUpdatedBy || null,
      outcomeUpdatedAt: outcome?.outcomeUpdatedAt || null,
    }
  })

  const qualified: QualifiedLead[] = allContacts.filter((c) => isQualifiedLead(c))

  return {
    range: { from: resolvedFrom, to: resolvedTo },
    qualified,
    // Leads fetched but below the bar — a count only, per HANDOFF.md
    // ("rejected inquiry... shown as a count only").
    rejectedCount: allContacts.length - qualified.length,
    // Same truncation caveat as getSocialContacts: only the first
    // SEARCH_PAGE_LIMIT contacts are fetched.
    truncated: total > results.length,
  }
}

const UNKNOWN_CAMPAIGN_LABEL = 'Unknown'

export type CampaignLeadStat = {
  campaignKey: string
  newContacts: number
  qualifiedLeads: number
}

// Per-campaign new-contact/qualified-lead counts for contacts HubSpot
// attributes to Google Ads (hs_analytics_source = PAID_SEARCH), for the
// Advertising page's cross-system reconciliation (Ads spend/conversions
// vs. real CRM-verified leads). A lead counts as qualified under the same
// phone, email, and city rule as Overview. Grouped by hs_analytics_source_data_2,
// falling back to _data_1 — HubSpot's own docs are ambiguous about which of
// the two carries the campaign name vs. network for paid-search sources,
// so this should be double-checked against real PAID_SEARCH contacts once
// they exist and swapped if it's the wrong field.
export async function getQualifiedLeadsByCampaign({
  from,
  to,
}: { from?: string; to?: string } = {}): Promise<{
  range: { from: string; to: string }
  byCampaign: CampaignLeadStat[]
  truncated: boolean
}> {
  const { from: resolvedFrom, to: resolvedTo } = resolveRange({ from, to })

  const fromMs = String(Date.parse(`${resolvedFrom}T00:00:00.000Z`))
  const toMs = String(Date.parse(`${resolvedTo}T23:59:59.999Z`))

  const client = createHubspotClient()
  const response = await client.post('/crm/v3/objects/contacts/search', {
    filterGroups: [
      {
        filters: [
          { propertyName: 'hs_analytics_source', operator: 'EQ', value: 'PAID_SEARCH' },
          { propertyName: 'createdate', operator: 'BETWEEN', value: fromMs, highValue: toMs },
          { propertyName: 'ducere_record_source', operator: 'NOT_HAS_PROPERTY' },
        ],
      },
    ],
    properties: [
      'email',
      'firstname',
      'lastname',
      'phone',
      'mobilephone',
      'city',
      'lifecyclestage',
      'hs_analytics_source_data_1',
      'hs_analytics_source_data_2',
      'hs_google_click_id',
      'createdate',
    ],
    sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
    limit: SEARCH_PAGE_LIMIT,
  })

  const total = response.data.total || 0
  const results = response.data.results || []
  const outcomes = await leadOutcomesRepo.getAll()

  const byCampaignMap = new Map<string, CampaignLeadStat>()
  for (const result of results as Array<{ id: string; properties?: Record<string, string | null> }>) {
    const properties = result.properties || {}
    if (outcomes[result.id]?.outcome === NOT_A_LEAD) continue
    const lead = isLead({
      recordSource: null,
      lifecycleStage: properties.lifecyclestage,
      name: [properties.firstname, properties.lastname].filter(Boolean).join(' '),
      email: properties.email,
      phone: properties.phone || properties.mobilephone,
    })
    if (!lead) continue
    const campaignKey = properties.hs_analytics_source_data_2 || properties.hs_analytics_source_data_1 || UNKNOWN_CAMPAIGN_LABEL

    const entry = byCampaignMap.get(campaignKey) || { campaignKey, newContacts: 0, qualifiedLeads: 0 }
    entry.newContacts += 1
    if (isQualifiedLead({ city: properties.city, phone: properties.phone || properties.mobilephone, email: properties.email })) {
      entry.qualifiedLeads += 1
    }
    byCampaignMap.set(campaignKey, entry)
  }

  return {
    range: { from: resolvedFrom, to: resolvedTo },
    byCampaign: Array.from(byCampaignMap.values()),
    // Same truncation caveat as getSocialContacts: only the first
    // SEARCH_PAGE_LIMIT contacts are fetched, so counts are only complete
    // when `total <= results.length`.
    truncated: total > results.length,
  }
}

// The Leads page's view of a lead. Counts and contact details stay live in
// HubSpot; the outcome is merged in from leadOutcomes.repo.ts.
export type Lead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  createdAt: string | null
  source: LeadSource
  /** From the ducere_advisor property, e.g. "rick_keller" → "Rick Keller". */
  advisor: string | null
  /** Investable assets, for leads added by hand (the website form doesn't ask yet). */
  investableAssets: string | null
  referredBy: string | null
  /** Added on the Leads page rather than arriving through HubSpot. */
  addedByHand: boolean
  outcome: string
  outcomeReason: string | null
  outcomeUpdatedBy: string | null
  outcomeUpdatedAt: string | null
}

const LEAD_PROPERTIES = [
  'email',
  'firstname',
  'lastname',
  'phone',
  'mobilephone',
  'createdate',
  'lifecyclestage',
  'ducere_record_source',
  'ducere_advisor',
  'hs_analytics_source',
  'hs_analytics_source_data_1',
  'hs_analytics_source_data_2',
  'zoom_webinar_registration_count',
]

function advisorName(value: string | null | undefined): string | null {
  if (!value?.trim()) return null
  return value
    .trim()
    .split(/[_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

type ContactResult = { id: string; properties?: Record<string, string | null> }

// Contacts that are leads (isLead), shaped for the Leads page.
function toLeads(results: ContactResult[], outcomes: Record<string, leadOutcomesRepo.OutcomeRecord>): Lead[] {
  return results.flatMap((result): Lead[] => {
    const p = result.properties || {}
    const name = [p.firstname, p.lastname].filter(Boolean).join(' ').trim()
    const phone = p.phone || p.mobilephone || null
    const lead = isLead({ recordSource: p.ducere_record_source, lifecycleStage: p.lifecyclestage, name, email: p.email, phone })
    if (!lead) return []
    const outcome = outcomes[result.id]
    const details = outcome?.details
    return [
      {
        id: result.id,
        name,
        email: p.email || null,
        phone,
        // A hand-added lead counts from when they first got in touch.
        createdAt: details?.firstContactDate ? `${details.firstContactDate}T12:00:00.000Z` : p.createdate || null,
        source: (details?.source as LeadSource | undefined) ?? leadSourceFromHubspot(p),
        advisor: advisorName(p.ducere_advisor),
        investableAssets: details?.investableAssets ?? null,
        referredBy: details?.referredBy ?? null,
        addedByHand: Boolean(details),
        outcome: outcome?.outcome || leadOutcomesRepo.DEFAULT_OUTCOME,
        outcomeReason: outcome?.outcomeReason ?? null,
        outcomeUpdatedBy: outcome?.outcomeUpdatedBy || null,
        outcomeUpdatedAt: outcome?.outcomeUpdatedAt || null,
      },
    ]
  })
}

// Every lead created in the range (all pages, not just the first 100),
// newest first. Synced records are excluded in the search itself, which is
// what keeps the result small.
export async function getLeads({ from, to }: { from: string; to: string }): Promise<Lead[]> {
  const client = createHubspotClient()
  const outcomes = await leadOutcomesRepo.getAll()
  const results: ContactResult[] = []
  let after: string | undefined
  do {
    const { data } = await client.post('/crm/v3/objects/contacts/search', {
      filterGroups: [
        {
          filters: [
            {
              propertyName: 'createdate',
              operator: 'BETWEEN',
              value: String(Date.parse(`${from}T00:00:00.000Z`)),
              highValue: String(Date.parse(`${to}T23:59:59.999Z`)),
            },
            { propertyName: 'ducere_record_source', operator: 'NOT_HAS_PROPERTY' },
          ],
        },
      ],
      properties: LEAD_PROPERTIES,
      sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
      limit: SEARCH_PAGE_LIMIT,
      ...(after ? { after } : {}),
    })
    results.push(...(data.results ?? []))
    after = data.paging?.next?.after
  } while (after)

  // Hand-added leads count in the month of their first contact, which can
  // be earlier than the month they were entered: pull those in, and drop
  // ones entered this month that belong to another.
  const inMonth = (date: string) => date >= from && date <= to
  const fetched = new Set(results.map((r) => r.id))
  const handAdded = Object.values(outcomes).filter((o) => o.details && inMonth(o.details.firstContactDate))
  const missing = handAdded.map((o) => o.id).filter((id) => !fetched.has(id))
  if (missing.length > 0) results.push(...(await readContacts(missing)))

  return toLeads(results, outcomes)
    .filter((lead) => !lead.addedByHand || inMonth((lead.createdAt ?? '').slice(0, 10)))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

async function readContacts(ids: string[]): Promise<ContactResult[]> {
  const client = createHubspotClient()
  const results: ContactResult[] = []
  // The batch read takes up to 100 ids per call.
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await client.post('/crm/v3/objects/contacts/batch/read', {
      inputs: ids.slice(i, i + 100).map((id) => ({ id })),
      properties: LEAD_PROPERTIES,
    })
    results.push(...(data.results ?? []))
  }
  return results
}

// Leads still in the pipeline (Qualified, Still talking, or the older In
// conversation) that arrived before `before` (YYYY-MM-DD):
// the Leads page's earlier leads still in progress. Read by id, since an
// outcome can belong to a lead from any month.
export async function getLeadsInProgress({ before }: { before: string }): Promise<Lead[]> {
  const outcomes = await leadOutcomesRepo.getAll()
  const ids = Object.values(outcomes)
    .filter((o) => STILL_IN_PROGRESS.includes(o.outcome))
    .map((o) => o.id)
  if (ids.length === 0) return []
  const results = await readContacts(ids)
  const startMs = Date.parse(`${before}T00:00:00.000Z`)
  return toLeads(results, outcomes)
    .filter((lead) => lead.createdAt && Date.parse(lead.createdAt) < startMs)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

// Creates a hand-added lead as a HubSpot contact, so every lead lives in
// HubSpot. Only fields HubSpot already has are set here; the rest is
// stored alongside the lead's outcome (see leadOutcomes.repo.ts).
export async function createLeadContact(input: {
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
  /** A ducere_advisor value, e.g. "rick_keller". */
  advisor: string | null
}): Promise<{ id: string }> {
  const client = createHubspotClient()
  const properties: Record<string, string> = { firstname: input.firstName }
  if (input.lastName) properties.lastname = input.lastName
  if (input.email) properties.email = input.email
  if (input.phone) properties.phone = input.phone
  if (input.advisor) properties.ducere_advisor = input.advisor
  try {
    const { data } = await client.post('/crm/v3/objects/contacts', { properties })
    return { id: String(data.id) }
  } catch (err) {
    const status = (err as { response?: { status?: number; data?: { message?: string } } }).response?.status
    if (status === 409) throw new AppError(409, 'A contact with this email already exists in HubSpot.')
    if (status === 401 || status === 403) {
      throw new AppError(502, 'HubSpot refused to create the contact: the HubSpot key needs permission to write contacts.')
    }
    const message = (err as { response?: { data?: { message?: string } } }).response?.data?.message
    throw new AppError(502, `HubSpot could not create the contact${message ? `: ${message}` : ''}`)
  }
}
