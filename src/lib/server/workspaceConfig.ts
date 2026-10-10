// The app shows Ducere's own data only: one shared workspace that every
// signed-in user works in. That workspace is an existing projects/{id}
// document (where the months, costs, imports and AI overviews already live),
// named by DEFAULT_PROJECT_ID. GA4 is one property for the whole app, named
// by GA4_PROPERTY_ID. Both are read from server env vars, never from a user.
//
// Kept free of imports so the tests can load it directly; workspace.ts and
// googleAnalytics.service.ts wrap these with the real env and AppError.

/** The workspace's project id, or null when it isn't set (or isn't a usable Firestore doc id). */
export function normalizeWorkspaceId(raw: string | null | undefined): string | null {
  const id = (raw ?? '').trim()
  // A Firestore doc id can't contain '/', be '.' or '..', or start and end with '__'.
  if (!id || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id)) return null
  return id
}

export type WorkspaceCheck =
  | { ok: true; id: string }
  | { ok: false; status: 404 | 503; message: string }

export const WORKSPACE_NOT_CONFIGURED =
  'The workspace isn’t set up yet. Set DEFAULT_PROJECT_ID on the server and redeploy.'

/**
 * Whether a project id from a URL is the workspace. Any other id is a 404,
 * the same answer as a project that doesn't exist; an unset workspace is a
 * 503 (a server setting, not something the caller did).
 */
export function checkWorkspaceId(projectId: string, workspaceId: string | null): WorkspaceCheck {
  if (!workspaceId) return { ok: false, status: 503, message: WORKSPACE_NOT_CONFIGURED }
  if (projectId !== workspaceId) return { ok: false, status: 404, message: 'Project not found' }
  return { ok: true, id: workspaceId }
}

/**
 * The GA4 property id from GA4_PROPERTY_ID: the number shown in GA4 Admin >
 * Property settings, with or without the API's "properties/" prefix.
 * Anything else (blank, a measurement id like G-XXXX, letters) is null, so
 * GA4 reads as not set up rather than failing on every report.
 */
export function normalizeGaPropertyId(raw: string | null | undefined): string | null {
  const match = /^(?:properties\/)?(\d+)$/.exec((raw ?? '').trim())
  return match ? match[1] : null
}
