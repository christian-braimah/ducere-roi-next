// Firestore CRUD helpers for projects/{projectId}/costs/{costId} — the
// "investment" side of ROI. No ownership checks happen here: every caller
// is reached only via routes that already ran requireProjectOwnership, so
// by the time projectId gets here it's known to belong to the requesting
// user.
//
// Document shape:
//   { amount: number, currency: string, occurredAt: Timestamp,
//     source: 'manual' | 'linkedin' | 'hubspot', externalId?: string }
// `source`/`externalId` are only ever set by sync code paths (not this
// human-facing repo's callers) so re-syncing can upsert by externalId
// instead of appending duplicates.
import type { Query } from 'firebase-admin/firestore'
import { getFirestore } from '../firebaseAdmin'

export type CostRecord = { id: string; amount?: unknown; occurredAt?: unknown; [key: string]: unknown }

function collection(projectId: string) {
  return getFirestore().collection('projects').doc(projectId).collection('costs')
}

// Lists a project's cost entries, optionally narrowed to an occurredAt
// range. `from`/`to` are plain strings from the query params (e.g. ISO
// dates) — Firestore range queries need real Date objects, hence the
// `new Date(...)` conversion before building the `where` clauses.
export async function list(
  projectId: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<CostRecord[]> {
  let query: Query = collection(projectId)

  if (from) {
    query = query.where('occurredAt', '>=', new Date(from))
  }
  if (to) {
    query = query.where('occurredAt', '<=', new Date(to))
  }

  const snap = await query.get()
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as CostRecord)
}

// Adds a new cost doc under the project and reads it back so the caller
// gets the full stored shape (including the generated id) rather than just
// echoing what was passed in.
export async function create(projectId: string, data: Record<string, unknown>): Promise<CostRecord> {
  const ref = await collection(projectId).add(data)
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}

// Partial update (PATCH semantics) of a single cost doc. Returns null
// rather than throwing when the doc doesn't exist so the caller can turn
// that into a 404 without a separate existence check of its own.
export async function update(
  projectId: string,
  costId: string,
  data: Record<string, unknown>,
): Promise<CostRecord | null> {
  const ref = collection(projectId).doc(costId)
  const snap = await ref.get()
  if (!snap.exists) return null

  await ref.update(data)
  const updated = await ref.get()
  return { id: updated.id, ...updated.data() }
}

// Deletes a cost doc; returns false (instead of throwing) if it was already
// gone, again so the caller can map that to a clean 404.
export async function remove(projectId: string, costId: string): Promise<boolean> {
  const ref = collection(projectId).doc(costId)
  const snap = await ref.get()
  if (!snap.exists) return false

  await ref.delete()
  return true
}
