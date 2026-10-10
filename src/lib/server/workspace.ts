// Authorization gate for every route nested under /api/projects/:projectId.
// Call after `requireAuth`. There is one shared workspace (see
// workspaceConfig.ts), so the only project id any route accepts is
// DEFAULT_PROJECT_ID; any other id is a 404.
//
// It takes the verified caller even though nothing here checks it yet: when
// role-based access arrives, the check (e.g. "may this caller see or edit
// the workspace?") goes in here (or in requireAuth) without touching every
// route again. It's async for the same reason, so a role lookup can read
// Firestore.
import { AppError } from './AppError'
import type { AuthContext } from './auth'
import { getEnv } from './env'
import { checkWorkspaceId, normalizeWorkspaceId, WORKSPACE_NOT_CONFIGURED } from './workspaceConfig'

export type Workspace = { id: string }

/** The workspace's project id, or a 503 when DEFAULT_PROJECT_ID isn't set. */
export function workspaceProjectId(): string {
  const id = normalizeWorkspaceId(getEnv().defaultProjectId)
  if (!id) throw new AppError(503, WORKSPACE_NOT_CONFIGURED)
  return id
}

export async function requireWorkspace(caller: AuthContext, projectId: string): Promise<Workspace> {
  void caller
  const check = checkWorkspaceId(projectId, normalizeWorkspaceId(getEnv().defaultProjectId))
  if (!check.ok) throw new AppError(check.status, check.message)
  return { id: check.id }
}
