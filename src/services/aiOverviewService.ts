import { apiFetch } from './apiClient'
import type { AiOverview } from '@/lib/aiOverview/types'

export type { AiOverview }

export async function getAiOverview(idToken: string, projectId: string, year: number): Promise<AiOverview> {
  return apiFetch<AiOverview>(`/api/projects/${projectId}/overview/ai?year=${year}`, idToken)
}

export async function regenerateAiOverview(idToken: string, projectId: string, year: number): Promise<AiOverview> {
  return apiFetch<AiOverview>(`/api/projects/${projectId}/overview/ai?year=${year}`, idToken, { method: 'POST' })
}
