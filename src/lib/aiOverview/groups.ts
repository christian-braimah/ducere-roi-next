import type { MetricFacts, MetricKey } from './types'

// How the quarter comparison sections its metrics. Kept here rather than on
// the stored facts so overviews saved before a metric moved still group.
export const METRIC_GROUPS: { key: string; label: string; metrics: MetricKey[] }[] = [
  {
    key: 'website',
    label: 'Website',
    metrics: ['websiteActiveUsers', 'websiteNewUsers', 'websiteLikelyBotUsers', 'contactFormSubmissions'],
  },
  {
    key: 'social',
    label: 'Social',
    metrics: ['socialContacts', 'linkedinNewFollowers', 'linkedinPageViews', 'linkedinImpressions'],
  },
  { key: 'ads', label: 'Ads', metrics: ['adsSpend', 'adsClicks', 'adsConversions'] },
  {
    key: 'leads',
    label: 'Leads & Cost',
    metrics: ['investment', 'mediaSpend', 'qualifiedLeads', 'costPerLead', 'mediaCostPerLead', 'becameClient'],
  },
]

// The facts' metrics split into those sections, in section order, dropping
// empty sections. Any metric not listed lands in a trailing "Other".
export function groupMetrics(metrics: MetricFacts[]): { key: string; label: string; metrics: MetricFacts[] }[] {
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
