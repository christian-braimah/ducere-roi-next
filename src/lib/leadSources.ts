// What brought a lead to Ducere — one list for the whole app. Filled from
// HubSpot's tracking where it can tell; anything it can't tell is Unknown.
export const LEAD_SOURCES = [
  'Advisor referral',
  'Client or personal referral',
  'Organic search',
  'Google Ads',
  'LinkedIn',
  'Webinar',
  'Event or other',
  'Unknown',
] as const

export type LeadSource = (typeof LEAD_SOURCES)[number]

// From HubSpot's original traffic source (hs_analytics_source and its two
// detail fields) and Zoom webinar registrations. Referrals and events can't
// be told apart from tracking — those need the form question or an advisor.
export function leadSourceFromHubspot(p: {
  hs_analytics_source?: string | null
  hs_analytics_source_data_1?: string | null
  hs_analytics_source_data_2?: string | null
  zoom_webinar_registration_count?: string | null
}): LeadSource {
  if (Number(p.zoom_webinar_registration_count) > 0) return 'Webinar'
  const detail = `${p.hs_analytics_source_data_1 ?? ''} ${p.hs_analytics_source_data_2 ?? ''}`.toLowerCase()
  switch (p.hs_analytics_source) {
    case 'PAID_SEARCH':
      return 'Google Ads'
    case 'ORGANIC_SEARCH':
      return 'Organic search'
    case 'SOCIAL_MEDIA':
    case 'PAID_SOCIAL':
      return detail.includes('linkedin') ? 'LinkedIn' : 'Unknown'
    default:
      return 'Unknown'
  }
}

// Sources that came through a person, where "Referred by" is asked.
export const REFERRAL_SOURCES: LeadSource[] = ['Advisor referral', 'Client or personal referral']

export const INVESTABLE_ASSETS = ['Under $1M', '$1M to $5M', '$5M to $10M', '$10M+'] as const

// Advisors as HubSpot's ducere_advisor property spells them.
export const ADVISORS = [
  { value: 'rick_keller', label: 'Rick Keller' },
  { value: 'zane_keller', label: 'Zane Keller' },
  { value: 'jack_stemper', label: 'Jack Stemper' },
  { value: 'alexis_miranda', label: 'Alexis Miranda' },
] as const

// A lead's status (stored as its "outcome"). New leads are reviewed with
// NEW_LEAD_STATUSES; qualified leads from earlier months move on with
// IN_PROGRESS_STATUSES. The Overview's original statuses (In conversation,
// Not a fit, No response) stay valid for leads already marked with them.
export const AWAITING_REVIEW = 'Not yet marked'
export const NEW_LEAD_STATUSES = ['Qualified', 'Not qualified', 'Became client', 'Not a lead'] as const
export const IN_PROGRESS_STATUSES = ['Still talking', 'Became client', 'Went elsewhere'] as const
export const LEAD_OUTCOMES = [
  AWAITING_REVIEW,
  'Qualified',
  'Not qualified',
  'Became client',
  'Not a lead',
  'Still talking',
  'Went elsewhere',
  'In conversation',
  'Not a fit',
  'No response',
] as const

export type LeadOutcome = (typeof LEAD_OUTCOMES)[number]

// Statuses that need a reason, and the reasons offered.
export const OUTCOME_REASONS: Partial<Record<LeadOutcome, readonly string[]>> = {
  'Not qualified': [
    'Below asset minimum',
    'Wants a product, not advice',
    'Needs a service we don’t offer',
    'Could not reach after 3 attempts',
    'Other',
  ],
  'Not a lead': ['Spam or bot', 'Existing client', 'Vendor, job seeker or sales pitch', 'Duplicate'],
}

// The statuses offered when adding a lead; those needing a reason are set on the page.
export const ADD_LEAD_STATUSES = [AWAITING_REVIEW, 'Qualified', 'Became client'] as const

// Still in the pipeline: shown under earlier leads still in progress.
export const STILL_IN_PROGRESS: readonly string[] = ['Qualified', 'Still talking', 'In conversation']

// Taken out of every lead count and cost per lead.
export const NOT_A_LEAD = 'Not a lead'
