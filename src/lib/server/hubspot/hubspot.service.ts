// HubSpot listResources, sync, and the "Social" contacts feed — calls into
// ./client.ts. There's no per-user connect/disconnect flow: this app talks
// to a single HubSpot account via one account-wide Service Key
// (HUBSPOT_SERVICE_KEY, set at deploy time), not a credential each user
// pastes in.
import { createHubspotClient } from './client'
import * as leadOutcomesRepo from '../firestore/leadOutcomes.repo'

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
      recentSubmissions: [],
      unavailableReason: `No HubSpot form found named "${process.env.HUBSPOT_CONTACT_FORM_NAME || DEFAULT_CONTACT_FORM_NAME}".`,
    }
  }

  const client = createHubspotClient()
  const byMonth = new Map(monthIdsBetween(range.from, range.to).map((month) => [month, 0]))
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

// Placeholder qualified-lead geography bar — per HANDOFF.md, this is
// explicitly provisional ("the criteria above are placeholders... Rick sets
// the asset minimum and the geography, in writing"). Matched by city name
// (case-insensitive) since HubSpot has no "county" property. Replace with
// Rick's real definition once agreed.
const ORANGE_COUNTY_CITIES = new Set([
  'newport beach', 'irvine', 'costa mesa', 'corona del mar', 'laguna beach',
  'laguna niguel', 'huntington beach', 'anaheim', 'santa ana', 'tustin',
  'newport coast', 'orange', 'fullerton', 'mission viejo', 'lake forest',
])
const CLARK_COUNTY_CITIES = new Set(['las vegas', 'henderson', 'north las vegas', 'boulder city', 'summerlin'])

function isInQualifyingGeography(city: string | null | undefined): boolean {
  if (!city) return false
  const normalized = city.trim().toLowerCase()
  return ORANGE_COUNTY_CITIES.has(normalized) || CLARK_COUNTY_CITIES.has(normalized)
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

// Qualified-lead query for the Overview page: contacts created in the
// range, filtered to the (placeholder) geography bar plus complete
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
        filters: [{ propertyName: 'createdate', operator: 'BETWEEN', value: fromMs, highValue: toMs }],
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
  ).map((result) => {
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

  const qualified: QualifiedLead[] = allContacts.filter(
    (c) => isInQualifyingGeography(c.city) && Boolean(c.phone) && Boolean(c.email),
  )

  return {
    range: { from: resolvedFrom, to: resolvedTo },
    qualified,
    // Contacts fetched but below the bar — a count only, per HANDOFF.md
    // ("rejected inquiry... shown as a count only").
    rejectedCount: allContacts.length - qualified.length,
    // Same truncation caveat as getSocialContacts: only the first
    // SEARCH_PAGE_LIMIT contacts are fetched.
    truncated: total > results.length,
  }
}

// Lifecycle stages counted as a "qualified lead" for the Advertising page's
// reconciliation view. HubSpot's `lifecyclestage` enum also has
// 'opportunity'/'customer' further down the funnel — deliberately not
// counted here since "qualified lead" is the specific thing the design
// tracks, not "anything past lead".
const QUALIFIED_LIFECYCLE_STAGES = new Set(['marketingqualifiedlead', 'salesqualifiedlead'])

const UNKNOWN_CAMPAIGN_LABEL = 'Unknown'

export type CampaignLeadStat = {
  campaignKey: string
  newContacts: number
  qualifiedLeads: number
}

// Per-campaign new-contact/qualified-lead counts for contacts HubSpot
// attributes to Google Ads (hs_analytics_source = PAID_SEARCH), for the
// Advertising page's cross-system reconciliation (Ads spend/conversions
// vs. real CRM-verified leads). Grouped by hs_analytics_source_data_2,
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
        ],
      },
    ],
    properties: [
      'hs_analytics_source_data_1',
      'hs_analytics_source_data_2',
      'hs_google_click_id',
      'lifecyclestage',
      'createdate',
    ],
    sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
    limit: SEARCH_PAGE_LIMIT,
  })

  const total = response.data.total || 0
  const results = response.data.results || []

  const byCampaignMap = new Map<string, CampaignLeadStat>()
  for (const result of results as Array<{ properties?: Record<string, string | null> }>) {
    const properties = result.properties || {}
    const campaignKey = properties.hs_analytics_source_data_2 || properties.hs_analytics_source_data_1 || UNKNOWN_CAMPAIGN_LABEL

    const entry = byCampaignMap.get(campaignKey) || { campaignKey, newContacts: 0, qualifiedLeads: 0 }
    entry.newContacts += 1
    if (properties.lifecyclestage && QUALIFIED_LIFECYCLE_STAGES.has(properties.lifecyclestage)) {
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
