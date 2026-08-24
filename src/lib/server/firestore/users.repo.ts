// Firestore CRUD helpers for users/{uid} — the doc ID is always the Firebase
// uid, so lookups never need a query, just a direct doc read.
//
// Document shape: { uid: string, email: string | null, createdAt: Timestamp }
// There's no signup endpoint that creates these directly — Firebase Auth
// owns account creation, and the users/{uid} doc is lazily created on first
// GET /api/auth/me using whatever email the verified ID token carried.
import { FieldValue } from 'firebase-admin/firestore'
import { getFirestore } from '../firebaseAdmin'

export type UserRecord = { id: string; [key: string]: unknown }

const COLLECTION = 'users'

function collection() {
  return getFirestore().collection(COLLECTION)
}

export async function getById(uid: string): Promise<UserRecord | null> {
  const snap = await collection().doc(uid).get()
  if (!snap.exists) return null
  return { id: snap.id, ...snap.data() }
}

// Creates the user's profile doc. `createdAt` uses Firestore's
// serverTimestamp() sentinel rather than `new Date()` so the recorded time
// is Firestore's own clock, not this server's — avoids clock-skew issues
// across instances.
export async function create(uid: string, { email }: { email?: string | null } = {}): Promise<UserRecord> {
  const ref = collection().doc(uid)
  await ref.set({
    uid,
    email: email || null,
    createdAt: FieldValue.serverTimestamp(),
  })

  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}
