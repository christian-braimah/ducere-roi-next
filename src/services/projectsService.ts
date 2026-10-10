import { apiFetch } from './apiClient'

export type Project = {
  id: string
  name: string
  /** Who created the project; kept on the document, not used for access. */
  ownerId?: string
  [key: string]: unknown
}

// GET /api/projects returns a bare array (unlike /api/integrations and
// /api/metrics, which wrap their responses in a { key: ... } envelope): the
// one shared workspace, as a one-item list. Projects aren't created from the
// app.
export async function listProjects(idToken: string): Promise<Project[]> {
  return apiFetch<Project[]>('/api/projects', idToken)
}
