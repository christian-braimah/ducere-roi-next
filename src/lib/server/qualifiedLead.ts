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

export function isQualifiedLead(lead: {
  city: string | null | undefined
  phone: string | null | undefined
  email: string | null | undefined
}): boolean {
  return isQualifyingCity(lead.city) && Boolean(lead.phone) && Boolean(lead.email)
}
