import { apiFetch } from './apiClient'
import type { AiOverview } from '@/lib/aiOverview/types'

export type { AiOverview }

export async function getAiOverview(idToken: string, projectId: string, year: number): Promise<AiOverview> {
  return apiFetch<AiOverview>(`/api/projects/${projectId}/overview/ai?year=${year}`, idToken)
}

export async function regenerateAiOverview(idToken: string, projectId: string, year: number): Promise<AiOverview> {
  return apiFetch<AiOverview>(`/api/projects/${projectId}/overview/ai?year=${year}`, idToken, { method: 'POST' })
}

// Saves the team's context notes for a quarter ('2026-Q3'). Fetch the
// overview again afterwards: it regenerates with the new notes.
export async function saveOverviewNotes(idToken: string, projectId: string, quarter: string, notes: string): Promise<void> {
  await apiFetch(`/api/projects/${projectId}/overview/ai/notes`, idToken, {
    method: 'PUT',
    body: JSON.stringify({ quarter, notes }),
  })
}
