import { apiFetch } from './apiClient'
import type { PeriodFunnel } from '@/lib/leadFunnel'
import type { Alerts } from '@/lib/alerts'
import type { OverviewPeriod } from '@/lib/overviewPeriods'

export type Lead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  city: string | null
  createdAt: string | null
  source: string | null
  outcome: string
  /** Set by the Warehouse Sync, so it can't be changed in the portal. */
  statusFromWarehouse: boolean
  /** The matched Ducere Portal record, if any. */
  portal: PortalRecord | null
  outcomeUpdatedBy: string | null
  outcomeUpdatedAt: string | null
}

export type PeriodSummary = { id: string; label: string }

export type PeriodInfo = {
  id: string
  label: string
  status: 'open' | 'closed'
  closedAt: string | null
  restated: boolean
  restateReason: string | null
  restatedAt: string | null
  restatedBy: string | null
  unlocked: boolean
  locked: boolean
}

export type MonthHeadline = {
  investment: number | null
  mediaSpend: number | null
  mediaNote: string | null
  /** Which channels the media spend covers, e.g. "Google Ads". */
  mediaChannels: string | null
  qualifiedLeads: number
  becameClient: number
  costPerLead: number | null
  mediaCostPerLead: number | null
}

export type PreviousMonth = {
  investment: number | null
  mediaSpend: number | null
  qualifiedLeads: number | null
  becameClient: number | null
  costPerLead: number | null
  mediaCostPerLead: number | null
}

export type ToDate = {
  clientsWon: number
  investment: number | null
  costPerClient: number | null
  monthsEntered: number
  monthsMissing: number
}

export type MonthPoint = { month: string; investment: number | null; clientsWon: number }

export type MonthInputs = {
  investment: number | null
  investmentEntered: boolean
  linkedin: number | null
  linkedinEntered: boolean
  googleAdsManual: number | null
  googleAdsEntered: boolean
  googleAdsFromBigQuery: number | null
}

export type Overview = {
  period: PeriodInfo
  periods: PeriodSummary[]
  leads: Lead[]
  rejectedCount: number
  inputs: MonthInputs
  headline: MonthHeadline
  previous: PreviousMonth
  /** The window `previous` covers: all of last month, or its first `elapsedDays` while this month runs. */
  comparison: { previous: { from: string; to: string }; elapsedDays: number | null }
  toDate: ToDate
  trend: MonthPoint[]
}

export async function getOverview(idToken: string, projectId: string, periodId?: string): Promise<Overview> {
  const params = new URLSearchParams()
  if (periodId) params.set('period', periodId)
  const query = params.toString()
  return apiFetch<Overview>(`/api/projects/${projectId}/overview${query ? `?${query}` : ''}`, idToken)
}

export async function updatePeriod(
  idToken: string,
  projectId: string,
  periodId: string,
  data: { investment?: number; mediaSpend?: { googleAds?: number; linkedin?: number } },
) {
  return apiFetch<{ period: PeriodInfo }>(`/api/projects/${projectId}/overview/periods/${periodId}`, idToken, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function closePeriod(idToken: string, projectId: string, periodId: string) {
  return apiFetch<{ period: PeriodInfo }>(`/api/projects/${projectId}/overview/periods/${periodId}/close`, idToken, {
    method: 'POST',
  })
}

export async function unlockPeriod(idToken: string, projectId: string, periodId: string) {
  return apiFetch<{ period: PeriodInfo }>(`/api/projects/${projectId}/overview/periods/${periodId}/unlock`, idToken, {
    method: 'POST',
  })
}

export async function restatePeriod(idToken: string, projectId: string, periodId: string, reason: string) {
  return apiFetch<{ period: PeriodInfo }>(
    `/api/projects/${projectId}/overview/periods/${periodId}/restate`,
    idToken,
    { method: 'POST', body: JSON.stringify({ reason }) },
  )
}

// `reason` is required for Not qualified and Not a lead (see OUTCOME_REASONS).
// `revert` (Undo) puts back the lead's previous "last updated" who/when
// instead of stamping now; see lib/leadOutcomeRevert.ts.
export async function setLeadOutcome(
  idToken: string,
  projectId: string,
  leadId: string,
  outcome: string,
  reason: string | null = null,
  revert?: { outcomeUpdatedAt: string | null; outcomeUpdatedBy: string | null },
) {
  return apiFetch(`/api/projects/${projectId}/overview/leads/${leadId}`, idToken, {
    method: 'PATCH',
    body: JSON.stringify(revert ? { outcome, reason, revert } : { outcome, reason }),
  })
}

export type PortalRecord = {
  status: string
  /** Confirmed by the portal's tags, or HubSpot's Lifecycle Stage alone. */
  statusFrom: 'portal' | 'lifecycle'
  advisor: string | null
  tags: string[]
  syncedAt: string | null
  /** 'none' when the lead is the portal record itself. */
  matchedOn: 'email' | 'phone' | 'name' | 'none'
}

// The Leads page's lead (see hubspot.service.ts's Lead).
export type MonthLead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  createdAt: string | null
  source: string
  advisor: string | null
  investableAssets: string | null
  referredBy: string | null
  addedByHand: boolean
  /** Readable Record source detail 1 and traffic drill-downs. */
  origin: { cameInThrough: string | null; trafficSource: string | null; trafficDetail: string | null }
  outcome: string
  /** Set by the Warehouse Sync, so it can't be changed in the portal. */
  statusFromWarehouse: boolean
  /** The matched Ducere Portal record: its own status (Prospect or Client), advisor and tags. */
  portal: PortalRecord | null
  outcomeReason: string | null
  outcomeUpdatedBy: string | null
  outcomeUpdatedAt: string | null
}

export type MonthLeads = { month: string; leads: MonthLead[]; earlier: MonthLead[] }

// GET /api/projects/:projectId/leads?month=YYYY-MM
export async function getMonthLeads(idToken: string, projectId: string, month: string): Promise<MonthLeads> {
  return apiFetch<MonthLeads>(`/api/projects/${projectId}/leads?month=${month}`, idToken)
}

export type NewLead = {
  name: string
  email: string
  phone: string
  firstContactDate: string
  source: string
  referredBy: string
  investableAssets: string | null
  advisor: string | null
  outcome: string
  notes: string
}

// POST /api/projects/:projectId/leads — creates the lead in HubSpot.
export async function addLead(idToken: string, projectId: string, lead: NewLead): Promise<{ id: string }> {
  return apiFetch<{ id: string }>(`/api/projects/${projectId}/leads`, idToken, {
    method: 'POST',
    body: JSON.stringify(lead),
  })
}

// GET /api/projects/:projectId/overview/funnel?kind=&key=
export async function getPeriodFunnel(idToken: string, projectId: string, period: OverviewPeriod): Promise<PeriodFunnel> {
  return apiFetch<PeriodFunnel>(`/api/projects/${projectId}/overview/funnel?kind=${period.kind}&key=${period.key}`, idToken)
}

// GET /api/projects/:projectId/leads/awaiting — this month's leads awaiting review.
export async function getAwaitingCount(idToken: string, projectId: string): Promise<{ month: string; count: number }> {
  return apiFetch<{ month: string; count: number }>(`/api/projects/${projectId}/leads/awaiting`, idToken)
}

// GET /api/projects/:projectId/alerts — what needs attention (the Alerts page and sidebar count).
export async function getAlerts(idToken: string, projectId: string): Promise<Alerts> {
  return apiFetch<Alerts>(`/api/projects/${projectId}/alerts`, idToken)
}
