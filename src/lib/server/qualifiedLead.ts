// Ducere's service area (Orange County and Clark County), for the Website
// page's visitors in the area, and the rule for what counts as a lead at
// all. Whether a lead is qualified is an advisor's call, made on the Leads
// page (or set by the Ducere Portal), not a rule here. The city list is
// provisional until the geography is confirmed in writing.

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

// Whether a HubSpot contact is a lead at all: a person who got in touch, not
// a record copied in from Ducere's other systems (those carry a
// ducere_record_source, e.g. "member" or "crm_person"), not an imported list
// (HubSpot's Record source "IMPORT": outreach lists and client CSVs, people
// who never got in touch) and not an existing client. Needs a name and a way
// to reach them.
export function isLead(contact: {
  recordSource: string | null | undefined
  /** HubSpot's Record source (hs_object_source_label), e.g. "FORM", "INTEGRATION", "IMPORT". */
  createdBy?: string | null | undefined
  lifecycleStage: string | null | undefined
  name: string | null | undefined
  email: string | null | undefined
  phone: string | null | undefined
}): boolean {
  return (
    !contact.recordSource &&
    contact.createdBy !== 'IMPORT' &&
    contact.lifecycleStage !== 'customer' &&
    Boolean(contact.name?.trim()) &&
    Boolean(contact.email || contact.phone)
  )
}
