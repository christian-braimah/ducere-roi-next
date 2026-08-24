// Firestore CRUD helpers for projects/{projectId}/returns/{returnId} — the
// "benefit/revenue" side of ROI, mirroring costs.repo.ts exactly. No
// ownership checks here either — callers arrive via requireProjectOwnership.
//
// Document shape:
//   { amount: number, currency: string, occurredAt: Timestamp,
//     source: 'manual' | 'linkedin' | 'hubspot', externalId?: string }
import type { Query } from 'firebase-admin/firestore'
import { getFirestore } from '../firebaseAdmin'

export type ReturnRecord = { id: string; amount?: unknown; occurredAt?: unknown; [key: string]: unknown }

function collection(projectId: string) {
  return getFirestore().collection('projects').doc(projectId).collection('returns')
}

// Lists a project's return entries, optionally narrowed to an occurredAt
// range (see costs.repo.ts#list for why the string params get wrapped in
// `new Date(...)`).
export async function list(
  projectId: string,
  { from, to }: { from?: string; to?: string } = {},
): Promise<ReturnRecord[]> {
  let query: Query = collection(projectId)

  if (from) {
    query = query.where('occurredAt', '>=', new Date(from))
  }
  if (to) {
    query = query.where('occurredAt', '<=', new Date(to))
  }

  const snap = await query.get()
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as ReturnRecord)
}

// Adds a new return doc and reads it back for the full stored shape.
export async function create(projectId: string, data: Record<string, unknown>): Promise<ReturnRecord> {
  const ref = await collection(projectId).add(data)
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}

// Partial update; returns null on a missing doc so the caller can respond
// 404 without a separate existence check.
export async function update(
  projectId: string,
  returnId: string,
  data: Record<string, unknown>,
): Promise<ReturnRecord | null> {
  const ref = collection(projectId).doc(returnId)
  const snap = await ref.get()
  if (!snap.exists) return null

  await ref.update(data)
  const updated = await ref.get()
  return { id: updated.id, ...updated.data() }
}

// Deletes a return doc; returns false if it was already gone.
export async function remove(projectId: string, returnId: string): Promise<boolean> {
  const ref = collection(projectId).doc(returnId)
  const snap = await ref.get()
  if (!snap.exists) return false

  await ref.delete()
  return true
}
