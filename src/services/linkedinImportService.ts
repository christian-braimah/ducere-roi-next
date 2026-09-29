import { apiFetch } from './apiClient'

export type LinkedInDailyRow = { date: string; [key: string]: unknown }
export type LinkedInBreakdownRow = { label: string; count: number }

export type LinkedInFollowersImport = {
  kind: 'followers'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  breakdowns: Record<string, LinkedInBreakdownRow[]>
}

export type LinkedInContentImport = {
  kind: 'content'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  posts: Array<Record<string, unknown>>
}

export type LinkedInVisitorsImport = {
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
