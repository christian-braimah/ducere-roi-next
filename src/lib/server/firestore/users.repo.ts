// Firestore CRUD helpers for users/{uid} — the doc ID is always the Firebase
// uid, so lookups never need a query, just a direct doc read.
//
// Document shape: { uid, email, role: 'ceo'|'staff', createdAt }
// There's no signup endpoint that creates these directly — Firebase Auth
// owns account creation, and the users/{uid} doc is lazily created on first
// GET /api/auth/me using whatever email the verified ID token carried.
// `role` is computed by the caller (see roles.ts's resolveRole) and passed
// in, rather than this repo importing roles.ts itself, to avoid a circular
// import (roles.ts's getRole/requireRole import this repo).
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
export async function create(
  uid: string,
  { email, role }: { email?: string | null; role: 'ceo' | 'staff' },
): Promise<UserRecord> {
  const ref = collection().doc(uid)
  await ref.set({
    uid,
    email: email || null,
    role,
    createdAt: FieldValue.serverTimestamp(),
  })

  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}
