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
import { leadOrigin, type LeadOrigin } from '@/lib/leadOrigin'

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
  /** Set from the lead's Warehouse Sync record (see getWarehouseLookup). */
  statusFromWarehouse: boolean
  /** The matched Ducere Portal record, if any. */
  portal: PortalRecord | null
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
  const [outcomes, warehouse] = await Promise.all([leadOutcomesRepo.getAll(), getWarehouseLookup()])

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
    const synced = warehouse({ email: p.email, phone: p.phone || p.mobilephone, name: fullName })
    return {
      id: result.id,
      name: fullName || p.email || 'Unknown',
      email: p.email || null,
      phone: p.phone || p.mobilephone || null,
      city: p.city || null,
      createdAt: p.createdate || null,
      source: p.hs_analytics_source_data_2 || p.hs_analytics_source_data_1 || null,
      outcome: synced?.status ?? (outcome?.outcome || leadOutcomesRepo.DEFAULT_OUTCOME),
      statusFromWarehouse: synced !== null,
      portal: synced?.portal ?? null,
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
  /** Readable Record source detail 1 and traffic drill-downs (see leadOrigin.ts). */
  origin: LeadOrigin
  /** Added on the Leads page rather than arriving through HubSpot. */
  addedByHand: boolean
  outcome: string
  /** The outcome comes from the lead's Warehouse Sync record and can't be changed here. */
  statusFromWarehouse: boolean
  /** The matched Ducere Portal record: its own status, advisor and tags. */
  portal: PortalRecord | null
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
  'hs_object_source_label',
  'hs_object_source_detail_1',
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

// Ducere Warehouse Sync records (ducere_record_source set) mirror Ducere's
// own client system, the source of truth for who is a prospect or client.
// A lead matching a synced Prospect is Qualified; a synced Client, Became
// client. Matched on email, phone (last 10 digits) or full name, since a
// synced record can carry a different email from the form the lead filled in.
const WAREHOUSE_STATUSES: Record<string, string> = { lead: 'Qualified', customer: 'Became client' }
// The portal's own name for each, shown on the page (HubSpot's labels).
const PORTAL_LABELS: Record<string, string> = { lead: 'Prospect', customer: 'Client' }
// Ducere tags for the services a client has, e.g. "IMA + IDM".
const SERVICE_TAGS = ['ima + idm', 'alternatives', 'idm only', '55ip']

type PortalProperties = Record<string, string | null | undefined>

const hasProspectTag = (p: PortalProperties) => splitTags(p.ducere_tags).some((tag) => tag.toLowerCase() === 'prospect')

// A synced record's stage: 'customer' (Client) or 'lead' (Prospect) by
// HubSpot's Lifecycle Stage, or 'lead' when the portal tags it "prospect"
// whatever the Lifecycle Stage says. Null when it's neither.
function portalStage(p: PortalProperties): 'lead' | 'customer' | null {
  if (p.lifecyclestage === 'customer') return 'customer'
  if (p.lifecyclestage === 'lead' || hasProspectTag(p)) return 'lead'
  return null
}

// What a synced record says. The status is confirmed by the portal when its
// tags agree (tagged "prospect", or a Client with a service tag); otherwise
// it rests on HubSpot's Lifecycle Stage alone.
function portalRecord(p: PortalProperties, matchedOn: PortalRecord['matchedOn']): PortalRecord {
  const status = PORTAL_LABELS[portalStage(p) ?? '']
  const tags = splitTags(p.ducere_tags)
  const lower = tags.map((tag) => tag.toLowerCase())
  const confirmed = status === 'Prospect' ? hasProspectTag(p) : lower.some((tag) => SERVICE_TAGS.includes(tag))
  return {
    status,
    statusFrom: confirmed ? 'portal' : 'lifecycle',
    advisor: advisorName(p.ducere_advisor),
    tags,
    syncedAt: p.ducere_synced_at || null,
    matchedOn,
  }
}

type MatchFields = { email?: string | null; phone?: string | null; name?: string | null }
/** What a lead's synced record says, and how the lead was matched to it. */
export type PortalRecord = {
  /** The portal's status: Prospect or Client. */
  status: string
  /** Confirmed by the portal's tags, or HubSpot's Lifecycle Stage alone. */
  statusFrom: 'portal' | 'lifecycle'
  advisor: string | null
  /** Ducere tags, e.g. "IMA + IDM". */
  tags: string[]
  syncedAt: string | null
  /** How the lead was matched to it; 'none' when the lead is the portal record itself. */
  matchedOn: 'email' | 'phone' | 'name' | 'none'
}
/** `status` is the lead's outcome (Qualified or Became client). */
export type WarehouseMatch = { status: string; portal: PortalRecord }
export type WarehouseLookup = (contact: MatchFields) => WarehouseMatch | null

const emailKey = (email?: string | null) => email?.trim().toLowerCase() || null
const phoneKey = (phone?: string | null) => {
  const digits = phone?.replace(/\D/g, '') ?? ''
  return digits.length >= 10 ? digits.slice(-10) : null
}
const nameKey = (name?: string | null) => name?.trim().toLowerCase().replace(/\s+/g, ' ') || null

// The keys a contact can be matched on: email, phones, and a full name.
function contactKeys(p: Record<string, string | null | undefined>): string[] {
  const name = nameKey([p.firstname, p.lastname].filter(Boolean).join(' '))
  return [
    emailKey(p.email) && `e:${emailKey(p.email)}`,
    phoneKey(p.phone) && `p:${phoneKey(p.phone)}`,
    phoneKey(p.mobilephone) && `p:${phoneKey(p.mobilephone)}`,
    // A first name alone is too common to match on.
    name?.includes(' ') ? `n:${name}` : null,
  ].filter((key): key is string => Boolean(key))
}

// ducere_tags is semicolon-separated: "Alternatives;IMA + IDM".
const splitTags = (tags?: string | null) => (tags ?? '').split(';').map((t) => t.trim()).filter(Boolean)

export async function getWarehouseLookup(): Promise<WarehouseLookup> {
  const byKey = new Map<string, WarehouseMatch>()
  const add = (key: string | null, match: WarehouseMatch) => {
    // Became client outranks Qualified when two records share a key.
    if (key && byKey.get(key)?.status !== 'Became client') byKey.set(key, match)
  }
  // Every synced record: a "prospect" tag counts whatever the Lifecycle Stage.
  for (const { properties: p = {} } of await searchPortalRecords({ propertyName: 'createdate', operator: 'HAS_PROPERTY' })) {
    const stage = portalStage(p)
    if (!stage) continue
    const status = WAREHOUSE_STATUSES[stage]
    const match = (matchedOn: PortalRecord['matchedOn']) => ({ status, portal: portalRecord(p, matchedOn) })
    add(emailKey(p.email) && `e:${emailKey(p.email)}`, match('email'))
    add(phoneKey(p.phone) && `p:${phoneKey(p.phone)}`, match('phone'))
    add(phoneKey(p.mobilephone) && `p:${phoneKey(p.mobilephone)}`, match('phone'))
    const name = nameKey([p.firstname, p.lastname].filter(Boolean).join(' '))
    // A first name alone is too common to match on.
    if (name?.includes(' ')) add(`n:${name}`, match('name'))
  }

  return (contact) => {
    const keys = [
      emailKey(contact.email) && `e:${emailKey(contact.email)}`,
      phoneKey(contact.phone) && `p:${phoneKey(contact.phone)}`,
      nameKey(contact.name)?.includes(' ') && `n:${nameKey(contact.name)}`,
    ]
    const matches = keys.flatMap((key) => (key && byKey.get(key)) || [])
    return matches.find((m) => m.status === 'Became client') ?? matches[0] ?? null
  }
}

// The Warehouse Sync status for one contact, if it has one: guards manual
// status changes.
export async function warehouseStatusFor(contactId: string): Promise<string | null> {
  const [contact] = await readContacts([contactId])
  if (!contact) return null
  const p = contact.properties || {}
  const lookup = await getWarehouseLookup()
  const match = lookup({ email: p.email, phone: p.phone || p.mobilephone, name: [p.firstname, p.lastname].filter(Boolean).join(' ') })
  return match?.status ?? null
}

// Contacts that are leads (isLead), shaped for the Leads page.
function toLeads(
  results: ContactResult[],
  outcomes: Record<string, leadOutcomesRepo.OutcomeRecord>,
  warehouse: WarehouseLookup,
): Lead[] {
  return results.flatMap((result): Lead[] => {
    const p = result.properties || {}
    const name = [p.firstname, p.lastname].filter(Boolean).join(' ').trim()
    const phone = p.phone || p.mobilephone || null
    const lead = isLead({ recordSource: p.ducere_record_source, lifecycleStage: p.lifecyclestage, name, email: p.email, phone })
    if (!lead) return []
    const outcome = outcomes[result.id]
    const details = outcome?.details
    const synced = warehouse({ email: p.email, phone, name })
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
        origin: details ? { cameInThrough: 'Added on Leads page', trafficSource: null, trafficDetail: null } : leadOrigin(p),
        addedByHand: Boolean(details),
        outcome: synced?.status ?? (outcome?.outcome || leadOutcomesRepo.DEFAULT_OUTCOME),
        statusFromWarehouse: synced !== null,
        portal: synced?.portal ?? null,
        outcomeReason: synced ? null : (outcome?.outcomeReason ?? null),
        outcomeUpdatedBy: outcome?.outcomeUpdatedBy || null,
        outcomeUpdatedAt: outcome?.outcomeUpdatedAt || null,
      },
    ]
  })
}

// Every lead created in the range (all pages, not just the first 100),
// newest first. Synced records are excluded in the search itself, which is
// what keeps the result small.
export async function getLeads(
  { from, to }: { from: string; to: string },
  warehouse?: WarehouseLookup,
): Promise<Lead[]> {
  const [outcomes, lookup, results] = await Promise.all([
    leadOutcomesRepo.getAll(),
    warehouse ?? getWarehouseLookup(),
    searchLeadContacts({
      propertyName: 'createdate',
      operator: 'BETWEEN',
      value: String(Date.parse(`${from}T00:00:00.000Z`)),
      highValue: String(Date.parse(`${to}T23:59:59.999Z`)),
    }),
  ])

  // Hand-added leads count in the month of their first contact, which can
  // be earlier than the month they were entered: pull those in, and drop
  // ones entered this month that belong to another.
  const inMonth = (date: string) => date >= from && date <= to
  const fetched = new Set(results.map((r) => r.id))
  const handAdded = Object.values(outcomes).filter((o) => o.details && inMonth(o.details.firstContactDate))
  const missing = handAdded.map((o) => o.id).filter((id) => !fetched.has(id))
  // A new array: `results` is the cached search, shared with other callers.
  const contacts = missing.length > 0 ? [...results, ...(await readContacts(missing))] : results

  return toLeads(contacts, outcomes, lookup)
    .filter((lead) => !lead.addedByHand || inMonth((lead.createdAt ?? '').slice(0, 10)))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

// Every non-synced contact matching `filter`, all pages, newest first.
// HubSpot contact searches are cached briefly: one page load (and the
// sidebar's count) runs several of the same searches, and each takes a
// second or more. Statuses come from Firestore and are always fresh; adding
// a lead clears the cache.
const SEARCH_CACHE_MS = 2 * 60_000
const searchCache = new Map<string, { at: number; results: Promise<ContactResult[]> }>()

// Callers share the cached array, so they must never modify it.
function cachedSearch(kind: string, filter: Record<string, string>, run: () => Promise<ContactResult[]>): Promise<ContactResult[]> {
  const key = `${kind}:${JSON.stringify(filter)}`
  const hit = searchCache.get(key)
  if (hit && Date.now() - hit.at < SEARCH_CACHE_MS) return hit.results
  const results = run().catch((err) => {
    searchCache.delete(key)
    throw err
  })
  searchCache.set(key, { at: Date.now(), results })
  return results
}

export function clearContactCache() {
  searchCache.clear()
}

function searchLeadContacts(filter: Record<string, string>): Promise<ContactResult[]> {
  return cachedSearch('leads', filter, () => fetchLeadContacts(filter))
}

async function fetchLeadContacts(filter: Record<string, string>): Promise<ContactResult[]> {
  const client = createHubspotClient()
  const results: ContactResult[] = []
  let after: string | undefined
  do {
    const { data } = await client.post('/crm/v3/objects/contacts/search', {
      filterGroups: [{ filters: [filter, { propertyName: 'ducere_record_source', operator: 'NOT_HAS_PROPERTY' }] }],
      properties: LEAD_PROPERTIES,
      sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
      limit: SEARCH_PAGE_LIMIT,
      ...(after ? { after } : {}),
    })
    results.push(...(data.results ?? []))
    after = data.paging?.next?.after
  } while (after)
  return results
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
// conversation) that arrived before `before` (YYYY-MM-DD): the Leads page's
// earlier leads still in progress. Those marked here are read by id, since an
// outcome can belong to a lead from any month; those qualified by the
// Warehouse Sync are found among every earlier lead. Every Ducere Portal
// prospect created before the month is added too (most arrived in bulk
// loads, so no month lists them), unless it's the other half of a lead.
export async function getLeadsInProgress(
  { before }: { before: string },
  warehouse?: WarehouseLookup,
): Promise<Lead[]> {
  const startMs = Date.parse(`${before}T00:00:00.000Z`)
  const [outcomes, lookup, allLeadContacts, portalRecords] = await Promise.all([
    leadOutcomesRepo.getAll(),
    warehouse ?? getWarehouseLookup(),
    searchLeadContacts({ propertyName: 'createdate', operator: 'HAS_PROPERTY' }),
    searchPortalRecords({ propertyName: 'createdate', operator: 'LT', value: String(startMs) }),
  ])
  const isEarlier = (createdAt: string | null | undefined) => Boolean(createdAt) && Date.parse(createdAt!) < startMs
  const earlierContacts = allLeadContacts.filter((r) => isEarlier(r.properties?.createdate))
  const fetched = new Set(earlierContacts.map((r) => r.id))
  const markedIds = Object.values(outcomes)
    .filter((o) => STILL_IN_PROGRESS.includes(o.outcome) && !fetched.has(o.id))
    .map((o) => o.id)
  const results = [...earlierContacts, ...(markedIds.length > 0 ? await readContacts(markedIds) : [])]
  const leads = toLeads(results, outcomes, lookup)
    .filter((lead) => STILL_IN_PROGRESS.includes(lead.outcome))
    .filter((lead) => isEarlier(lead.createdAt))

  // A person can have two synced records (e.g. "member" and "crm_person"):
  // keep the one the portal's tags confirm.
  const seen = leadKeySet(allLeadContacts)
  const prospects = portalRecords
    .filter(({ properties: p = {} }) => isPortalPerson(p) && portalStage(p) === 'lead')
    .sort((a, b) => Number(hasProspectTag(b.properties ?? {})) - Number(hasProspectTag(a.properties ?? {})))
    .filter((r) => {
      if (matchesAny(r, seen)) return false
      for (const key of contactKeys(r.properties ?? {})) seen.add(key)
      return true
    })
    .map(toPortalLead)

  return [...leads, ...prospects].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

// A day the Ducere Portal created at least this many HubSpot records was a
// bulk load (e.g. 101 on 2026-09-17), not that many new people.
const PORTAL_BULK_LOAD = 10

// Prospects and clients first added in the Ducere Portal during the month,
// shown on the Leads page beside the month's enquiries. A HubSpot record
// created on a bulk-load day is left out (its date is the load, not when the
// person arrived), as is one matching a lead, which already shows its status.
export async function getPortalLeads({ from, to }: { from: string; to: string }): Promise<Lead[]> {
  const toMs = String(Date.parse(`${to}T23:59:59.999Z`))
  const records = await searchPortalRecords({
    propertyName: 'createdate',
    operator: 'BETWEEN',
    value: String(Date.parse(`${from}T00:00:00.000Z`)),
    highValue: toMs,
  })

  const perDay = new Map<string, number>()
  for (const { properties: p = {} } of records) {
    const day = (p.createdate ?? '').slice(0, 10)
    perDay.set(day, (perDay.get(day) ?? 0) + 1)
  }
  const candidates = records.filter(
    ({ properties: p = {} }) => isPortalPerson(p) && (perDay.get((p.createdate ?? '').slice(0, 10)) ?? 0) < PORTAL_BULK_LOAD,
  )
  if (candidates.length === 0) return []

  // Every lead up to the month's end, to drop portal records that are a lead's other half.
  const leadKeys = leadKeySet(await searchLeadContacts({ propertyName: 'createdate', operator: 'LTE', value: toMs }))
  return candidates.filter((r) => !matchesAny(r, leadKeys)).map(toPortalLead)
}

// Synced records matching `filter`, all pages, newest first.
function searchPortalRecords(filter: Record<string, string>): Promise<ContactResult[]> {
  return cachedSearch('portal', filter, () => fetchPortalRecords(filter))
}

async function fetchPortalRecords(filter: Record<string, string>): Promise<ContactResult[]> {
  const client = createHubspotClient()
  const records: ContactResult[] = []
  let after: string | undefined
  do {
    const { data } = await client.post('/crm/v3/objects/contacts/search', {
      filterGroups: [{ filters: [filter, { propertyName: 'ducere_record_source', operator: 'HAS_PROPERTY' }] }],
      properties: [...LEAD_PROPERTIES, 'ducere_tags', 'ducere_synced_at'],
      sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
      limit: SEARCH_PAGE_LIMIT,
      ...(after ? { after } : {}),
    })
    records.push(...(data.results ?? []))
    after = data.paging?.next?.after
  } while (after)
  return records
}

// A named Prospect or Client.
const isPortalPerson = (p: PortalProperties) =>
  Boolean(portalStage(p) && [p.firstname, p.lastname].filter(Boolean).join(' ').trim())

// The match keys of the contacts that are leads (see isLead); others, e.g.
// an existing client's contact, mustn't hide a portal record.
function leadKeySet(contacts: ContactResult[]): Set<string> {
  const keys = new Set<string>()
  for (const { properties: p = {} } of contacts) {
    const name = [p.firstname, p.lastname].filter(Boolean).join(' ').trim()
    const phone = p.phone || p.mobilephone
    if (!isLead({ recordSource: p.ducere_record_source, lifecycleStage: p.lifecyclestage, name, email: p.email, phone })) continue
    for (const key of contactKeys(p)) keys.add(key)
  }
  return keys
}

const matchesAny = ({ properties: p = {} }: ContactResult, keys: Set<string>) => contactKeys(p).some((key) => keys.has(key))

// A synced record shown as a row of its own: its status is the portal's.
function toPortalLead({ id, properties: p = {} }: ContactResult): Lead {
  const stage = portalStage(p) ?? ''
  return {
    id,
    name: [p.firstname, p.lastname].filter(Boolean).join(' ').trim(),
    email: p.email || null,
    phone: p.phone || p.mobilephone || null,
    createdAt: p.createdate || null,
    source: 'Unknown',
    advisor: advisorName(p.ducere_advisor),
    investableAssets: null,
    referredBy: null,
    origin: leadOrigin(p),
    addedByHand: false,
    outcome: WAREHOUSE_STATUSES[stage],
    statusFromWarehouse: true,
    portal: portalRecord(p, 'none'),
    outcomeReason: null,
    outcomeUpdatedBy: null,
    outcomeUpdatedAt: null,
  }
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
    clearContactCache()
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
