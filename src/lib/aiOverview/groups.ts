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
    metrics: [
      'linkedinNewFollowers',
      'linkedinPageViews',
      'linkedinImpressions',
      'linkedinPosts',
      'linkedinImpressionsPerPost',
      'linkedinEngagementRate',
    ],
  },
  { key: 'ads', label: 'Ads', metrics: ['adsSpend', 'adsClicks', 'adsClickThroughRate'] },
  {
    key: 'leads',
    label: 'Leads & Cost',
    metrics: ['leads', 'qualifiedLeads', 'becameClient', 'investment', 'mediaSpend', 'costPerLead', 'mediaCostPerLead'],
  },
]

// Metrics left out of the quarter comparison table. The bot estimate and
// the derived ratios still go to the AI, to caveat and explain changes; the
// rest were retired but can still appear in an overview saved before.
const NOT_IN_TABLE = new Set([
  'websiteLikelyBotUsers',
  'websiteBotShare',
  'websiteFormsPer1kVisitors',
  'adsCostPerClick',
  'socialContacts',
  'adsConversions',
  'linkedinReach',
])

/** Whether a metric is shown in the quarter comparison table. */
export function shownInTable(key: string): boolean {
  return !NOT_IN_TABLE.has(key)
}

/** Whether the AI overview may list this metric as a high or low: only table metrics. */
export function shownInOverview(key: string): boolean {
  return shownInTable(key)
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
