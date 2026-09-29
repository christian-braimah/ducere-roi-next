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

export type Assumptions = { avgHouseholdAum: number; feePct: number; tenureYears: number; priorClients: number }

export type ReturnResult = {
  invested: number
  households: number
  revenueYear1: number
  revenueOverTenure: number
  returnMultipleYear1: number | null
  returnMultipleTenure: number | null
  costPerHousehold: number | null
  paybackMonths: number | null
}

export type Commentary = { changed: string; next: string; need: string }
export type Reach = { rickLinkedInReach: number; zaneLinkedInReach: number; articlesPublished: number }
export type MediaSpend = { googleAds: number; linkedin: number }

type OverviewBase = {
  period: PeriodInfo
  periods: PeriodSummary[]
  leads: Lead[]
  rejectedCount: number
  commentary: Commentary
  reach: Reach
}

export type PeriodTrendPoint = { month: string; investment: number; revenueYear1: number }

export type Overview = OverviewBase & {
  trend: PeriodTrendPoint[]
  investment: number
  agreedFee: number
  /** All-in: total investment per qualified lead. */
  costPerLead: number | null
  mediaSpend: number
  mediaSpendBySource: MediaSpend
  /** Where the Google Ads part of mediaSpend came from. */
  googleAdsSpendSource: 'bigquery' | 'manual'
  /** Media only: media spend per qualified lead. */
  mediaCostPerLead: number | null
  mediaDriftGap: number | null
  assumptions: Assumptions
  return: ReturnResult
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
  // mediaSpend may be partial: the period is merge-saved, so sending only
  // `linkedin` leaves the stored Google Ads figure untouched.
  data: Partial<{ investment: number; agreedFee: number; assumptions: Assumptions; commentary: Commentary; mediaSpend: Partial<MediaSpend>; reach: Reach }>,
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
