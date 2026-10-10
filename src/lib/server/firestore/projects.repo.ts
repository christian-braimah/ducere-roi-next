// Firestore CRUD helpers for the top-level projects/{projectId} collection.
//
// Document shape: { ownerId: string (Firebase uid), name: string,
// description?: string }. `ownerId` is the multi-tenancy boundary for the
// whole app — every list/get/update/delete path either filters by it
// (listByOwner) or has already been checked against it by
// requireProjectAccess before reaching here.
import { getFirestore } from '../firebaseAdmin'

export type ProjectRecord = { id: string; [key: string]: unknown }

const COLLECTION = 'projects'

function collection() {
  return getFirestore().collection(COLLECTION)
}

// One project by id (the shared workspace, for GET /api/projects).
export async function get(projectId: string): Promise<ProjectRecord | null> {
  const snap = await collection().doc(projectId).get()
  return snap.exists ? { id: snap.id, ...snap.data() } : null
}

// Returns only the projects owned by this uid — this is what backs
// GET /api/projects, and it's the reason a user only ever sees their own
// projects in a plain list (no explicit auth check needed here because the
// query itself excludes everyone else's data).
export async function listByOwner(ownerId: string): Promise<ProjectRecord[]> {
  const snap = await collection().where('ownerId', '==', ownerId).get()
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as ProjectRecord)
}

// Creates a project doc. Callers are responsible for making sure
// `data.ownerId` is the verified uid, never something read from the
// request body.
export async function create(data: Record<string, unknown>): Promise<ProjectRecord> {
  const ref = await collection().add(data)
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}

// Partial update of a project doc. No ownership check here — the calling
// route has already run requireProjectAccess before reaching this.
export async function update(projectId: string, data: Record<string, unknown>): Promise<ProjectRecord> {
  await collection().doc(projectId).update(data)
  const snap = await collection().doc(projectId).get()
  return { id: snap.id, ...snap.data() }
}

export async function remove(projectId: string): Promise<void> {
  await collection().doc(projectId).delete()
}
