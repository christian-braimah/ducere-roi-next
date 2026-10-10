// Firestore CRUD helpers for projects/{projectId}/periods/{periodId} — the
// monthly open/closed/restated reporting lifecycle. periodId is always
// 'YYYY-MM', so lookups never need a query, just a direct doc read/write —
// same shape as costs.repo.ts/returns.repo.ts, just no `from`/`to` range
// query since a caller always knows the exact period id it wants.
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

// Newest first. Sorted here in memory rather than via Firestore's
// .orderBy() — a project accumulates at most one period doc per month, so
// there's no real cost to fetching unordered and sorting ourselves, and it
// sidesteps Firestore's indexing rules for ordering by document id
// entirely (which demanded a composite index in practice, even though a
// plain per-collection query "should" be covered by an automatic index).
export async function list(projectId: string): Promise<PeriodRecord[]> {
  const snap = await collection(projectId).get()
  return snap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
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

// Creates the month's record with `data` unless it already exists; never
// changes an existing one (Firestore create() fails with ALREADY_EXISTS,
// which is the expected outcome when two writes race to start a month).
export async function createIfMissing(projectId: string, periodId: string, data: Record<string, unknown>): Promise<void> {
  try {
    await collection(projectId).doc(periodId).create(data)
  } catch (err) {
    if ((err as { code?: unknown })?.code === 6) return // ALREADY_EXISTS
    throw err
  }
}
