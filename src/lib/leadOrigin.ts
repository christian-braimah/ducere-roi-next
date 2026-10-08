// Readable labels for where a HubSpot contact came from, for the Leads page.
// Raw values: Record source (hs_object_source_label), Record source detail 1
// (hs_object_source_detail_1) and Original Traffic Source Drill-Down 1 and 2
// (hs_analytics_source_data_1/_2). Unrecognised values pass through as-is.

type OriginProperties = {
  hs_object_source_label?: string | null
  hs_object_source_detail_1?: string | null
  hs_analytics_source?: string | null
  hs_analytics_source_data_1?: string | null
  hs_analytics_source_data_2?: string | null
}

export type LeadOrigin = {
  /** Record source detail 1: the form, integration or import that created the contact. */
  cameInThrough: string | null
  /** Drill-Down 1: the landing page, search engine or network; Integration or Import for offline contacts. */
  trafficSource: string | null
  /** Drill-Down 2: the search engine or campaign; the app or import's name for offline contacts. */
  trafficDetail: string | null
}

const DETAIL_LABELS: Record<string, string> = {
  'Website Contact Us Form': 'Form',
  Zoom: 'Zoom',
  'n8n.cloud': 'n8n automation',
  'Ducere Warehouse Sync': 'Ducere Portal',
}

const HIDDEN_KEYWORDS = 'Unknown keywords (SSL)'

const titleCase = (text: string) =>
  text
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')

function cameInThrough(p: OriginProperties): string | null {
  const detail = p.hs_object_source_detail_1?.trim()
  const recordSource = p.hs_object_source_label
  if (recordSource === 'CRM_UI') return 'Added in HubSpot'
  if (!detail) return recordSource ? titleCase(recordSource) : null
  if (DETAIL_LABELS[detail]) return DETAIL_LABELS[detail]
  if (/footer-form/i.test(detail)) return 'Footer form'
  if (recordSource === 'IMPORT') return `Import: ${detail}`
  return detail
}

// "www.ducerewealth.com/team/nicholas-bzovi" → "Team · Nicholas Bzovi".
function pageLabel(url: string): string {
  const path = url.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^[^/]+/, '').replace(/[?#].*$/, '')
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return 'Homepage'
  if (parts.length === 1) return `${titleCase(parts[0])} page`
  return parts.map(titleCase).join(' · ')
}

// Offline contacts carry INTEGRATION, IMPORT or CRM_UI in Drill-Down 1 and
// an app, import or user ID in Drill-Down 2. HubSpot shows that ID as the
// app or import's name, which is also Record source detail 1.
const OFFLINE_SOURCES: Record<string, string> = { INTEGRATION: 'Integration', IMPORT: 'Import', CRM_UI: 'CRM' }

function trafficSource(p: OriginProperties): string | null {
  const value = p.hs_analytics_source_data_1?.trim()
  if (!value) return null
  if (p.hs_analytics_source === 'OFFLINE') return OFFLINE_SOURCES[value] ?? titleCase(value)
  if (value === HIDDEN_KEYWORDS) return 'Search, keyword hidden'
  if (value === 'Auto-tagged PPC') return 'Google Ads'
  if (/^chatgpt\.com$/i.test(value)) return 'ChatGPT'
  if (/ducerewealth\.com/i.test(value)) return pageLabel(value)
  return value
}

function trafficDetail(p: OriginProperties): string | null {
  const value = p.hs_analytics_source_data_2?.trim()
  if (!value) return null
  if (p.hs_analytics_source === 'OFFLINE') {
    const detail = p.hs_object_source_detail_1?.trim()
    // A user ID can't be named: the HubSpot key can't read users.
    return detail ? (DETAIL_LABELS[detail] ?? detail) : null
  }
  if (value === HIDDEN_KEYWORDS) return 'Keyword hidden'
  // Ad click IDs mean nothing to a reader.
  if (/^[0-9a-f-]{32,36}$/i.test(value) || /^\d+$/.test(value)) return null
  if (/^[A-Z_]+$/.test(value)) return titleCase(value)
  return value
}

export function leadOrigin(p: OriginProperties): LeadOrigin {
  return { cameInThrough: cameInThrough(p), trafficSource: trafficSource(p), trafficDetail: trafficDetail(p) }
}
