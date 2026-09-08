// Firestore CRUD helpers for projects/{projectId}/periods/{periodId} — the
// monthly open/closed/restated reporting lifecycle. periodId is always
// 'YYYY-MM', so lookups never need a query, just a direct doc read/write —
// same shape as costs.repo.ts/returns.repo.ts, just no `from`/`to` range
// query since a caller always knows the exact period id it wants.
import { FieldPath } from 'firebase-admin/firestore'
import { getFirestore } from '../firebaseAdmin'

export type PeriodRecord = { id: string; [key: string]: unknown }

function collection(projectId: string) {
  return getFirestore().collection('projects').doc(projectId).collection('periods')
}

export async function get(projectId: string, periodId: string): Promise<PeriodRecord | null> {
  const snap = await collection(projectId).doc(periodId).get()
  if (!snap.exists) return null
  return { id: snap.id, ...snap.data() }
}

// Newest first (period ids sort lexicographically the same as
// chronologically, since they're all 'YYYY-MM'). Ordering by
// FieldPath.documentId() (not the literal string '__name__', which
// Firestore treats as a regular field and demands a composite index for)
// is natively supported in either direction with no index needed.
export async function list(projectId: string): Promise<PeriodRecord[]> {
  const snap = await collection(projectId).orderBy(FieldPath.documentId(), 'desc').get()
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
}

// Merge-set rather than costs.repo.ts's add()+update() split, since a
// period document is looked up by a caller-known id (the month), never
// auto-generated — this one function covers both "create" and "patch".
export async function set(
  projectId: string,
  periodId: string,
  data: Record<string, unknown>,
): Promise<PeriodRecord> {
  const ref = collection(projectId).doc(periodId)
  await ref.set(data, { merge: true })
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}
