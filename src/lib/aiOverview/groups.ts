import type { MetricFacts, MetricKey } from './types'

// How the quarter comparison sections its metrics. Kept here rather than on
// the stored facts so overviews saved before a metric moved still group.
export const METRIC_GROUPS: { key: string; label: string; metrics: MetricKey[] }[] = [
  {
    key: 'website',
    label: 'Website',
    metrics: ['websiteActiveUsers', 'websiteNewUsers', 'contactFormSubmissions'],
  },
  {
    key: 'social',
    label: 'Social',
    metrics: ['linkedinNewFollowers', 'linkedinPageViews', 'linkedinImpressions'],
  },
  { key: 'ads', label: 'Ads', metrics: ['adsSpend'] },
  {
    key: 'leads',
    label: 'Leads & Cost',
    metrics: ['investment', 'mediaSpend', 'qualifiedLeads', 'costPerLead', 'mediaCostPerLead', 'becameClient'],
  },
]

// Metrics left out of the quarter comparison table. The bot estimate still
// goes to the AI so it can caveat website numbers; the rest were retired
// but can still appear in an overview saved before they were.
const NOT_IN_TABLE = new Set(['websiteLikelyBotUsers', 'socialContacts', 'adsClicks', 'adsConversions', 'linkedinReach'])

/** Whether a metric is shown in the quarter comparison table. */
export function shownInTable(key: string): boolean {
  return !NOT_IN_TABLE.has(key)
}

/** Whether the AI overview may show a point about this metric (retired ones are dropped). */
export function shownInOverview(key: string): boolean {
  return key === 'websiteLikelyBotUsers' || shownInTable(key)
}

// The facts' metrics split into those sections, in section order, dropping
// empty sections and metrics not shown in the table. Any other metric not
// listed lands in a trailing "Other".
export function groupMetrics(metrics: MetricFacts[]): { key: string; label: string; metrics: MetricFacts[] }[] {
  metrics = metrics.filter((m) => shownInTable(m.key))
  const byKey = new Map(metrics.map((m) => [m.key, m]))
  const listed = new Set<MetricKey>(METRIC_GROUPS.flatMap((g) => g.metrics))
  const groups = METRIC_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    metrics: g.metrics.map((k) => byKey.get(k)).filter((m): m is MetricFacts => !!m),
  }))
  groups.push({ key: 'other', label: 'Other', metrics: metrics.filter((m) => !listed.has(m.key)) })
  return groups.filter((g) => g.metrics.length > 0)
}
