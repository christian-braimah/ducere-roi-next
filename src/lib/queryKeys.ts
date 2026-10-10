// TanStack Query keys for every cached API read (hooks/useApiQueries.ts).
// None holds the ID token, which Firebase refreshes hourly: a new token
// mustn't refetch everything. A signed-out or different user starts from an
// empty cache (AuthContext clears it), so keys needn't name the user either.
// Kept free of runtime imports so the tests can load it directly.
import type { OverviewPeriod } from './overviewPeriods'
import type { OverviewGranularity } from '../services/aiOverviewService'

type Range = { from: string; to: string }

export const queryKeys = {
  leads: (projectId: string) => ['leads', projectId] as const,
  monthLeads: (projectId: string, month: string) => ['leads', projectId, 'month', month] as const,
  awaiting: (projectId: string) => ['leads', projectId, 'awaiting'] as const,
  overview: (projectId: string, periodId: string) => ['overview', projectId, 'period', periodId] as const,
  funnels: (projectId: string) => ['overview', projectId, 'funnel'] as const,
  funnel: (projectId: string, period: OverviewPeriod) => ['overview', projectId, 'funnel', period.kind, period.key] as const,
  alerts: (projectId: string) => ['alerts', projectId] as const,
  aiOverview: (projectId: string, granularity: OverviewGranularity, year: number, focus?: string) =>
    ['overview', projectId, 'ai', granularity, year, focus ?? 'latest'] as const,
  syncStatus: (provider: string) => ['integrations', provider, 'sync-status'] as const,
  // The Website page's GA4 figures: every range of a project, and one range.
  // The earlier period a page compares with is just another range here.
  websiteMetricsAll: (projectId: string) => ['metrics', projectId, 'website'] as const,
  websiteMetrics: (projectId: string, range: Range) => ['metrics', projectId, 'website', range.from, range.to] as const,
  advertising: (projectId: string, range: Range) => ['metrics', projectId, 'advertising', range.from, range.to] as const,
  // Uploaded exports; the Social and Email pages filter them by range themselves.
  linkedinImports: (projectId: string) => ['imports', projectId, 'linkedin'] as const,
  emailImport: (projectId: string) => ['imports', projectId, 'email'] as const,
  // Zoom webinars are account-wide, not per project.
  webinars: () => ['webinars'] as const,
}
