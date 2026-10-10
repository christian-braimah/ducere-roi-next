// Authorization gate for every route nested under /api/projects/:projectId.
// Call after `requireAuth`, so `uid` is already a verified Firebase uid.
//
// Ducere works in one shared workspace (DEFAULT_PROJECT_ID): every
// signed-in person may use it. Who may sign in at all (a domain and named
// emails, then roles and admins) comes later. Any other project is still
// open only to its owner, decided by the stored `ownerId`, never by
// anything the client sends.
import { AppError } from './AppError'
import { getEnv } from './env'
import { getFirestore } from './firebaseAdmin'

export type AccessibleProject = { id: string; ownerId: string; [key: string]: unknown }

export async function requireProjectAccess(uid: string, projectId: string): Promise<AccessibleProject> {
  const snap = await getFirestore().collection('projects').doc(projectId).get()

  if (!snap.exists) {
    // 404 rather than "forbidden" for a missing project: there's nothing to
    // check access to.
    throw new AppError(404, 'Project not found')
  }

  const project = snap.data() as { ownerId: string; [key: string]: unknown }
  const isWorkspace = Boolean(getEnv().workspaceProjectId) && snap.id === getEnv().workspaceProjectId
  if (!isWorkspace && project.ownerId !== uid) {
    // Exists but isn't the caller's: 403, not 404 (an accepted trade-off
    // for a simpler status-code story).
    throw new AppError(403, 'Forbidden')
  }

  return { id: snap.id, ...project }
}
