import { apiFetch } from './apiClient'

export type Lead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  city: string | null
  createdAt: string | null
  source: string | null
  outcome: string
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

export async function setLeadOutcome(idToken: string, projectId: string, leadId: string, outcome: string) {
  return apiFetch(`/api/projects/${projectId}/overview/leads/${leadId}`, idToken, {
    method: 'PATCH',
    body: JSON.stringify({ outcome }),
  })
}
