import { apiFetch } from './apiClient'
import type { AiOverview, OverviewGranularity } from '@/lib/aiOverview/types'

export type { AiOverview, OverviewGranularity }

// `focus` picks a month ('2026-09') or quarter ('2026-Q3') other than the latest.
function overviewPath(projectId: string, year: number, granularity: OverviewGranularity, focus?: string): string {
  const query = granularity === 'month' ? 'granularity=month' : `year=${year}`
  return `/api/projects/${projectId}/overview/ai?${query}${focus ? `&focus=${focus}` : ''}`
}

// The quarterly overview for `year`, or with granularity 'month' the month
// tab's overview (year ignored).
export async function getAiOverview(
  idToken: string,
  projectId: string,
  year: number,
  granularity: OverviewGranularity = 'quarter',
  focus?: string,
): Promise<AiOverview> {
  return apiFetch<AiOverview>(overviewPath(projectId, year, granularity, focus), idToken)
}

export async function regenerateAiOverview(
  idToken: string,
  projectId: string,
  year: number,
  granularity: OverviewGranularity = 'quarter',
  focus?: string,
): Promise<AiOverview> {
  return apiFetch<AiOverview>(overviewPath(projectId, year, granularity, focus), idToken, { method: 'POST' })
}

// Saves the team's context notes for a quarter ('2026-Q3') or month
// ('2026-09'). Fetch the overview again afterwards: it regenerates with the
// new notes.
export async function saveOverviewNotes(idToken: string, projectId: string, quarter: string, notes: string): Promise<void> {
  await apiFetch(`/api/projects/${projectId}/overview/ai/notes`, idToken, {
    method: 'PUT',
    body: JSON.stringify({ quarter, notes }),
  })
}
