// Authorization gate for every route nested under /api/projects/:projectId
// (costs, returns, source-mappings, metrics, and the project detail routes
// themselves) — the Route Handler equivalent of the old Express
// `requireProjectOwnership` middleware. Call after `requireAuth`, so `uid`
// is already a verified Firebase uid by the time this runs.
//
// The critical rule here: ownership is always decided by reading the
// project document's `ownerId` field from Firestore and comparing it to the
// verified uid — never by trusting an ownerId the client might send in the
// request body or query string.
import { AppError } from './AppError'
import { getFirestore } from './firebaseAdmin'

export type OwnedProject = { id: string; ownerId: string; [key: string]: unknown }

export async function requireProjectOwnership(uid: string, projectId: string): Promise<OwnedProject> {
  const snap = await getFirestore().collection('projects').doc(projectId).get()

  if (!snap.exists) {
    // Report 404 rather than "forbidden" for a missing project — there's no
    // ownership to check yet, and this also avoids confirming/denying the
    // existence of a project the caller doesn't own via a different status
    // code (see the 403 branch below for the case where it does exist).
    throw new AppError(404, 'Project not found')
  }

  const project = snap.data() as { ownerId: string; [key: string]: unknown }
  if (project.ownerId !== uid) {
    // Project exists but belongs to a different user: 403, not 404 — this
    // does technically confirm the project id exists to a caller who
    // doesn't own it, an accepted trade-off here for a simpler status-code
    // story.
    throw new AppError(403, 'Forbidden')
  }

  return { id: snap.id, ...project }
}
