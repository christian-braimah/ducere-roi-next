// Placeholder qualified-lead bar. A contact qualifies with a phone, an
// email, and a city in this list. Asset level is not part of the rule:
// HubSpot has no field for it yet. The city list is provisional until the
// geography is confirmed in writing. Advertising and Overview both use this,
// so "qualified lead" means one thing.

const ORANGE_COUNTY_CITIES = new Set([
  'newport beach',
  'irvine',
  'costa mesa',
  'corona del mar',
  'laguna beach',
  'laguna niguel',
  'huntington beach',
  'anaheim',
  'santa ana',
  'tustin',
  'newport coast',
  'orange',
  'fullerton',
  'mission viejo',
  'lake forest',
])

const CLARK_COUNTY_CITIES = new Set(['las vegas', 'henderson', 'north las vegas', 'boulder city', 'summerlin'])

export function isQualifyingCity(city: string | null | undefined): boolean {
  if (!city) return false
  const normalized = city.trim().toLowerCase()
  return ORANGE_COUNTY_CITIES.has(normalized) || CLARK_COUNTY_CITIES.has(normalized)
}

// The same cities, checked against GA4's city and region. GA4 always has
// the state, so a namesake elsewhere (Orange, Texas; Henderson, Kentucky)
// doesn't count.
export function isServiceAreaCity(city: string, region: string): boolean {
  const normalized = city.trim().toLowerCase()
  const state = region.trim().toLowerCase()
  return (
    (state === 'california' && ORANGE_COUNTY_CITIES.has(normalized)) ||
    (state === 'nevada' && CLARK_COUNTY_CITIES.has(normalized))
  )
}

export function isQualifiedLead(lead: {
  city: string | null | undefined
  phone: string | null | undefined
  email: string | null | undefined
}): boolean {
  return isQualifyingCity(lead.city) && Boolean(lead.phone) && Boolean(lead.email)
}

// Whether a HubSpot contact is a lead at all: a person who got in touch, not
// a record copied in from Ducere's other systems (those carry a
// ducere_record_source, e.g. "member" or "crm_person") and not an existing
// client. Needs a name and a way to reach them. Checked before the
// qualified rule above, so synced clients and professional contacts never
// count as leads.
export function isLead(contact: {
  recordSource: string | null | undefined
  lifecycleStage: string | null | undefined
  name: string | null | undefined
  email: string | null | undefined
  phone: string | null | undefined
}): boolean {
  return (
    !contact.recordSource &&
    contact.lifecycleStage !== 'customer' &&
    Boolean(contact.name?.trim()) &&
    Boolean(contact.email || contact.phone)
  )
}
