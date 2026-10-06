import { apiFetch } from './apiClient'

export type EmailCampaign = {
  name: string
  /** 'YYYY-MM-DDTHH:mm:ss', as HubSpot exported it. */
  sentAt: string
  sentDate: string
  delivered: number | null
  /** Percentages, e.g. 24.3 for 24.3%. */
  openRate: number | null
  clickRate: number | null
  lastUpdatedBy: string | null
}

export type EmailImport = {
  kind: 'hubspotEmails'
  uploadedAt: string
  fileName: string
  emails: EmailCampaign[]
  draftCount: number
}

// The stored HubSpot email export, or null before the first upload.
export async function getEmailImport(idToken: string, projectId: string): Promise<EmailImport | null> {
  const response = await apiFetch<{ import: EmailImport | null }>(`/api/projects/${projectId}/email-import`, idToken)
  return response.import
}

// Uploads HubSpot's email dashboard export (.csv), replacing the stored one.
export async function uploadEmailExport(idToken: string, projectId: string, file: File): Promise<EmailImport> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await apiFetch<{ import: EmailImport }>(`/api/projects/${projectId}/email-import`, idToken, {
    method: 'POST',
    body: formData,
  })
  return response.import
}
