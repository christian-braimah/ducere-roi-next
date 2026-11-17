import { apiFetch } from './apiClient'

export type LinkedInDailyRow = { date: string; [key: string]: unknown }

// Whether a stored import came from an uploaded .xls or a live Community
// Management API sync. Absent on docs written before the API sync existed.
export type LinkedInImportSource = 'upload' | 'api'

export type LinkedInBreakdownRow = { label: string; count: number }

export type LinkedInFollowersImport = {
  source?: LinkedInImportSource
  kind: 'followers'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  breakdowns: Record<string, LinkedInBreakdownRow[]>
}

export type LinkedInContentImport = {
  source?: LinkedInImportSource
  kind: 'content'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  posts: Array<Record<string, unknown>>
}

export type LinkedInVisitorsImport = {
  source?: LinkedInImportSource
  kind: 'visitors'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  breakdowns: Record<string, LinkedInBreakdownRow[]>
}

export type LinkedInCompetitorsImport = {
  kind: 'competitors'
  uploadedAt: string
  periodStart: string | null
  periodEnd: string | null
  rows: Array<Record<string, unknown>>
}

export type LinkedInImport =
  | LinkedInFollowersImport
  | LinkedInContentImport
  | LinkedInVisitorsImport
  | LinkedInCompetitorsImport

export type LinkedInImports = {
  followers?: LinkedInFollowersImport
  content?: LinkedInContentImport
  visitors?: LinkedInVisitorsImport
  competitors?: LinkedInCompetitorsImport
}

// Whichever of the 4 LinkedIn export kinds have been uploaded so far for
// this project (some/all may be missing if not uploaded yet).
export async function getLinkedInImports(idToken: string, projectId: string): Promise<LinkedInImports> {
  const response = await apiFetch<{ imports: LinkedInImports }>(`/api/projects/${projectId}/linkedin-import`, idToken)
  return response.imports
}

// Uploads one LinkedIn Page Analytics export file (.xls/.xlsx) — the API
// auto-detects which kind it is and replaces that kind's stored data.
export async function uploadLinkedInExport(
  idToken: string,
  projectId: string,
  file: File,
): Promise<LinkedInImport> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiFetch<{ import: LinkedInImport }>(`/api/projects/${projectId}/linkedin-import`, idToken, {
    method: 'POST',
    body: formData,
  })
  return response.import
}

// --- Live Community Management API ------------------------------------
// The same three kinds above, fetched from LinkedIn instead of uploaded.
// A sync writes into the same stored docs, so getLinkedInImports() above
// is what reads the result either way.

export type LinkedInConnection = {
  /** False when this deployment has no LinkedIn app configured at all. */
  configured: boolean
  connected: boolean
  connectedAt: string | null
  expiresAt: string | null
  /** False when the connection has no refresh token and must be redone by hand. */
  renewable: boolean
  organizationUrn: string | null
  scopes: string[]
}

export async function getLinkedInConnection(idToken: string, projectId: string): Promise<LinkedInConnection> {
  return apiFetch<LinkedInConnection>(`/api/integrations/linkedin/status?projectId=${projectId}`, idToken)
}

// Asks the API for the LinkedIn consent URL to send the member to. The
// person who follows it has to be an admin of the Page, or LinkedIn grants
// the scopes and then refuses every analytics call.
export async function startLinkedInConnect(idToken: string, projectId: string): Promise<string> {
  const response = await apiFetch<{ authorizeUrl: string }>(
    `/api/integrations/linkedin/connect?projectId=${projectId}`,
    idToken,
  )
  return response.authorizeUrl
}

export type LinkedInSyncResult = {
  syncedAt: string
  range: { from: string; to: string }
  /** e.g. the 365-day limit clamping the requested range. */
  note: string | null
  counts: { followers: number; visitors: number; content: number; posts: number }
}

export async function syncLinkedIn(
  idToken: string,
  projectId: string,
  range: { from: string; to: string },
): Promise<LinkedInSyncResult> {
  const response = await apiFetch<{ sync: LinkedInSyncResult }>(`/api/projects/${projectId}/linkedin-sync`, idToken, {
    method: 'POST',
    body: JSON.stringify(range),
    headers: { 'Content-Type': 'application/json' },
  })
  return response.sync
}
