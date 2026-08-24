// HubSpot connect/validate, listResources, sync, and the "Social" contacts
// feed — calls into ./client.ts.
import axios from 'axios'
import { AppError } from '../AppError'
import { setHubspotToken } from '../secrets/hubspotSecret.service'
import * as integrationsRepo from '../firestore/integrations.repo'
import { createHubspotClient } from './client'

const PROVIDER = 'hubspot'

// Validates a *candidate* API key directly (not via Secret Manager — the key
// isn't stored yet, we're confirming it works before we persist it) with a
// lightweight authenticated GET against HubSpot's account-info endpoint.
async function validateConnection(apiKey: string) {
  try {
    const res = await axios.get('https://api.hubapi.com/account-info/v3/details', {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    return res.data
  } catch {
    throw new AppError(400, 'Invalid HubSpot API key')
  }
}

// Note: integrations are scoped per-user, so `connect`/`disconnect` need the
// calling uid in addition to the key.
export async function connect(uid: string, apiKey: string) {
  const accountInfo = await validateConnection(apiKey)
  await setHubspotToken(apiKey)

  const metadata = {
    connected: true,
    connectedAt: new Date().toISOString(),
    scopes: accountInfo.scopes || accountInfo.scopeToScopeGroup || null,
  }

  return integrationsRepo.setIntegration(uid, PROVIDER, metadata)
}

export async function disconnect(uid: string) {
  // Leave the Secret Manager secret's version history in place (Secret
  // Manager doesn't cleanly support hard-deleting a single version, and
  // retaining old versions is harmless). Only the Firestore connection
  // record is cleared here.
  await integrationsRepo.removeIntegration(uid, PROVIDER)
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
  const today = new Date()
  const twentyEightDaysAgo = new Date(today)
  twentyEightDaysAgo.setUTCDate(twentyEightDaysAgo.getUTCDate() - 28)

  const resolvedFrom = from || toIsoDate(twentyEightDaysAgo)
  const resolvedTo = to || toIsoDate(today)

  // HubSpot's CRM Search API BETWEEN filter on a date property (createdate)
  // requires millisecond-epoch values, not ISO calendar dates, so the
  // resolved range is converted here — once, right before the request — for
  // the API call only. `resolvedTo` is treated as inclusive of the whole day
  // (through 23:59:59.999 UTC), matching how a human reading "Aug 1 - Aug 28"
  // would expect the end date to be included, not cut off at midnight.
  const fromMs = String(Date.parse(`${resolvedFrom}T00:00:00.000Z`))
  const toMs = String(Date.parse(`${resolvedTo}T23:59:59.999Z`))

  const client = await createHubspotClient()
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
