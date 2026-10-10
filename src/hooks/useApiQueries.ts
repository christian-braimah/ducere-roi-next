'use client'

// Cached API data for every page and the sidebar, through TanStack Query
// (the client is set up in app/providers.tsx). Each query's key leaves out
// the ID token, which Firebase refreshes hourly: a new token mustn't
// refetch everything (keys: lib/queryKeys.ts).
//
// What changes what: a lead's status or a new lead changes the leads lists,
// the awaiting count and the Overview's funnel; a cost entry or a month
// close changes that month's overview and the funnel. The AI overview is
// left alone (the server regenerates it when its inputs change, and each
// regeneration calls the model).
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { useProject } from '@/context/ProjectContext'
import {
  addLead,
  getAlerts,
  getAwaitingCount,
  getMonthLeads,
  getOverview,
  getPeriodFunnel,
  setLeadOutcome,
  type MonthLead,
  type MonthLeads,
  type NewLead,
} from '@/services/overviewService'
import { getAiOverview, type OverviewGranularity } from '@/services/aiOverviewService'
import { getAdvertisingInsights, getSyncStatus, getWebsiteMetrics } from '@/services/metricsService'
import { getLinkedInImports } from '@/services/linkedinImportService'
import { getEmailImport } from '@/services/emailImportService'
import { getWebinars } from '@/services/webinarsService'
import type { MonthRange } from '@/lib/monthRange'
import type { OverviewPeriod } from '@/lib/overviewPeriods'
import { queryKeys } from '@/lib/queryKeys'

export { queryKeys }

// The signed-in user's token and project; queries wait until both exist.
function useSession() {
  const { idToken } = useAuth()
  const { currentProject } = useProject()
  const projectId = currentProject?.id ?? ''
  return { idToken: idToken ?? '', projectId, ready: Boolean(idToken && projectId) }
}

export function useMonthLeads(month: string) {
  const { idToken, projectId, ready } = useSession()
  return useQuery({
    queryKey: queryKeys.monthLeads(projectId, month),
    queryFn: () => getMonthLeads(idToken, projectId, month),
    enabled: ready,
  })
}

// A month's overview (costs, inputs, lock state); `periodId` 'YYYY-MM'.
// A read only (the server never creates the month on a GET), so the
// sidebar prefetches it too.
export function overviewOptions(idToken: string, projectId: string, periodId: string) {
  return queryOptions({
    queryKey: queryKeys.overview(projectId, periodId),
    queryFn: () => getOverview(idToken, projectId, periodId),
  })
}

export function useOverview(periodId: string) {
  const { idToken, projectId, ready } = useSession()
  return useQuery({
    ...overviewOptions(idToken, projectId, periodId),
    enabled: ready && Boolean(periodId),
    // Switching period keeps the last one on screen (dimmed, see
    // components/Updating.tsx) until the new one arrives, rather than a skeleton.
    placeholderData: keepPreviousData,
  })
}

export function useAwaitingCount() {
  const { idToken, projectId, ready } = useSession()
  return useQuery({
    queryKey: queryKeys.awaiting(projectId),
    queryFn: () => getAwaitingCount(idToken, projectId),
    enabled: ready,
  })
}

// Shared by the hook and the sidebar's prefetch, so both cache the same thing.
export function periodFunnelOptions(idToken: string, projectId: string, period: OverviewPeriod) {
  return queryOptions({
    queryKey: queryKeys.funnel(projectId, period),
    queryFn: () => getPeriodFunnel(idToken, projectId, period),
  })
}

export function usePeriodFunnelQuery(period: OverviewPeriod) {
  const { idToken, projectId, ready } = useSession()
  return useQuery({
    ...periodFunnelOptions(idToken, projectId, period),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}

// What needs attention: the Alerts page and the sidebar's count. The sidebar
// is on every page, and each alerts request reads every HubSpot lead and
// checks Google Ads and GA4, so it isn't re-asked on every page change or
// window focus: it's kept for 5 minutes, and anything that changes an alert
// (a lead's status, a new lead, costs, closing a month) invalidates it
// directly (invalidateLeadData / invalidateMonthData below).
export function useAlerts() {
  const { idToken, projectId, ready } = useSession()
  return useQuery({
    queryKey: queryKeys.alerts(projectId),
    queryFn: () => getAlerts(idToken, projectId),
    enabled: ready,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}

export function useAiOverviewQuery(year: number, granularity: OverviewGranularity, focus?: string) {
  const { idToken, projectId, ready } = useSession()
  return useQuery({
    queryKey: queryKeys.aiOverview(projectId, granularity, year, focus),
    queryFn: () => getAiOverview(idToken, projectId, year, granularity, focus),
    enabled: ready,
    placeholderData: keepPreviousData,
    // The server keeps it fresh for the day; no need to ask again on focus.
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  })
}

// Whether a source is connected (one Firestore read on the server, no call to
// the source itself): the Overview's header badges and the Website and
// Advertising pages' "last synced". Connections rarely change.
export function useSyncStatus(provider: 'google-analytics' | 'google-ads' | 'hubspot') {
  const { idToken } = useAuth()
  return useQuery({
    queryKey: queryKeys.syncStatus(provider),
    queryFn: () => getSyncStatus(idToken ?? '', provider),
    enabled: Boolean(idToken),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}

// The channel pages' data (Website, Advertising, Social, Email, Webinars).
// Each request is heavy (GA4 runs nine reports, Advertising reads BigQuery,
// HubSpot and GA4), so an answer is kept for 5 minutes: moving between
// pages, or back to a range seen before, shows it at once. They aren't
// re-asked on window focus or retried on failure (as before; a failure
// shows its error, and Apply asks again).
export const CHANNEL_STALE_TIME_MS = 5 * 60_000
const CHANNEL_DATA = { staleTime: CHANNEL_STALE_TIME_MS, refetchOnWindowFocus: false, retry: false } as const

// The options below are shared by the hooks and the sidebar's prefetch
// (components/layouts/Sidebar.tsx), so a prefetched answer is the one the
// page then reads.
export function websiteMetricsOptions(idToken: string, projectId: string, range: MonthRange) {
  return queryOptions({
    queryKey: queryKeys.websiteMetrics(projectId, range),
    queryFn: async () => (await getWebsiteMetrics(idToken, projectId, range)).metrics,
    ...CHANNEL_DATA,
  })
}

export function advertisingInsightsOptions(idToken: string, projectId: string, range: MonthRange) {
  return queryOptions({
    queryKey: queryKeys.advertising(projectId, range),
    queryFn: async () => (await getAdvertisingInsights(idToken, projectId, range)).insights,
    ...CHANNEL_DATA,
  })
}

export function linkedinImportsOptions(idToken: string, projectId: string) {
  return queryOptions({
    queryKey: queryKeys.linkedinImports(projectId),
    queryFn: () => getLinkedInImports(idToken, projectId),
    ...CHANNEL_DATA,
  })
}

export function emailImportOptions(idToken: string, projectId: string) {
  return queryOptions({
    queryKey: queryKeys.emailImport(projectId),
    queryFn: () => getEmailImport(idToken, projectId),
    ...CHANNEL_DATA,
  })
}

export function webinarsOptions(idToken: string) {
  return queryOptions({
    queryKey: queryKeys.webinars(),
    queryFn: () => getWebinars(idToken),
    ...CHANNEL_DATA,
  })
}

// A range's GA4 figures; `range` null (no earlier period to compare with)
// asks nothing. Switching range keeps the last one on screen, dimmed, until
// the new one arrives. A page asks for its range and, separately, the
// earlier period, so its own figures show without waiting for the second.
export function useWebsiteMetrics(range: MonthRange | null) {
  const { idToken, projectId, ready } = useSession()
  const target = range ?? { from: '', to: '' }
  return useQuery({
    ...websiteMetricsOptions(idToken, projectId, target),
    enabled: ready && range != null,
    placeholderData: keepPreviousData,
  })
}

export function useAdvertisingInsights(range: MonthRange | null) {
  const { idToken, projectId, ready } = useSession()
  const target = range ?? { from: '', to: '' }
  return useQuery({
    ...advertisingInsightsOptions(idToken, projectId, target),
    enabled: ready && range != null,
    placeholderData: keepPreviousData,
  })
}

export function useLinkedInImports() {
  const { idToken, projectId, ready } = useSession()
  return useQuery({ ...linkedinImportsOptions(idToken, projectId), enabled: ready })
}

export function useEmailImport() {
  const { idToken, projectId, ready } = useSession()
  return useQuery({ ...emailImportOptions(idToken, projectId), enabled: ready })
}

// Account-wide (Zoom), so it only waits for the token.
export function useWebinars() {
  const { idToken } = useAuth()
  return useQuery({ ...webinarsOptions(idToken ?? ''), enabled: Boolean(idToken) })
}

// Every lead-based figure: the leads lists, the awaiting count, the funnel and the alerts.
export function invalidateLeadData(queryClient: QueryClient, projectId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.leads(projectId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.funnels(projectId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.alerts(projectId) }),
  ])
}

type OutcomeChange = {
  lead: MonthLead
  outcome: string
  reason: string | null
  /** Undo: the "last updated" who/when to put back (see lib/leadOutcomeRevert.ts). */
  revert?: { outcomeUpdatedAt: string | null; outcomeUpdatedBy: string | null }
}

// Sets a lead's status. The row changes at once (rolled back if saving
// fails); then the counts that depend on it refresh.
export function useSetLeadOutcome() {
  const { idToken, projectId } = useSession()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ lead, outcome, reason, revert }: OutcomeChange) =>
      setLeadOutcome(idToken, projectId, lead.id, outcome, reason, revert),
    onMutate: async ({ lead, outcome, reason, revert }: OutcomeChange) => {
      const key = ['leads', projectId, 'month'] as const
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueriesData<MonthLeads>({ queryKey: key })
      const update = (list: MonthLead[]) =>
        list.map((l) => (l.id === lead.id ? { ...l, outcome, outcomeReason: reason, ...(revert ?? {}) } : l))
      queryClient.setQueriesData<MonthLeads>({ queryKey: key }, (data) =>
        data ? { ...data, leads: update(data.leads), earlier: update(data.earlier) } : data,
      )
      return { previous }
    },
    onError: (_err, _change, context) => {
      for (const [key, data] of context?.previous ?? []) queryClient.setQueryData(key, data)
    },
    onSettled: () => invalidateLeadData(queryClient, projectId),
  })
}

export function useAddLead() {
  const { idToken, projectId } = useSession()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (lead: NewLead) => addLead(idToken, projectId, lead),
    onSuccess: () => invalidateLeadData(queryClient, projectId),
  })
}

// After a cost entry, a close, unlock or restatement: that month's overview
// and every funnel (its Google Ads cost) refresh.
export function invalidateMonthData(queryClient: QueryClient, projectId: string, periodId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.overview(projectId, periodId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.funnels(projectId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.alerts(projectId) }),
  ])
}
