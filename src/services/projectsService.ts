import { apiFetch } from './apiClient'

export type Project = {
  id: string
  name: string
  ownerId: string
  [key: string]: unknown
}

// GET/POST /api/projects return bare values (an array, or the created
// object) — unlike /api/integrations and /api/metrics, which wrap their
// responses in a { key: ... } envelope. Match whichever shape the actual
// backend controller returns, not a single guessed convention.
export async function listProjects(idToken: string): Promise<Project[]> {
  return apiFetch<Project[]>('/api/projects', idToken)
}

export async function createProject(idToken: string, name: string): Promise<Project> {
  return apiFetch<Project>('/api/projects', idToken, {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}
