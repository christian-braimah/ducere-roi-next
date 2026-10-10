// Firestore read helper for the top-level projects/{projectId} collection.
//
// Document shape: { ownerId: string (Firebase uid of whoever created it),
// name: string, description?: string }. The app now has one shared workspace
// (DEFAULT_PROJECT_ID, see workspace.ts), so projects are no longer listed by
// owner, created, renamed or deleted from the app; `ownerId` is kept on the
// existing document only as a record of who created it.
import { getFirestore } from '../firebaseAdmin'

export type ProjectRecord = { id: string; [key: string]: unknown }

const COLLECTION = 'projects'

export async function getById(projectId: string): Promise<ProjectRecord | null> {
  const snap = await getFirestore().collection(COLLECTION).doc(projectId).get()
  if (!snap.exists) return null
  return { id: snap.id, ...snap.data() }
}
