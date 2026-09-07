// Replaces Google Secret Manager: stores runtime-writable secret material
// (HubSpot API key, per-user LinkedIn OAuth tokens) as AES-256-GCM
// ciphertext in Firestore instead. Read/write to this collection is only
// ever done via the Admin SDK (privileged, bypasses Firestore Security
// Rules), and the value is encrypted at rest with crypto.ts, so this is not
// "secrets in plaintext in the database" — it's the same threat model
// Secret Manager gave us, without the extra IAM/bootstrap-a-secret-resource
// setup step.
//
// Drop-in API-compatible replacement for the old secretManager.ts
// (getSecret/putSecret), so callers didn't need to change beyond the
// import path.
import { getFirestore } from '../firebaseAdmin'
import { encrypt, decrypt } from '../crypto'

const COLLECTION = 'serverSecrets'

export async function getSecret(name: string): Promise<string> {
  const snap = await getFirestore().collection(COLLECTION).doc(name).get()
  if (!snap.exists) return ''
  const value = (snap.data() as { value?: string }).value
  return value ? decrypt(value) : ''
}

export async function putSecret(name: string, value: string): Promise<void> {
  await getFirestore()
    .collection(COLLECTION)
    .doc(name)
    .set({ value: encrypt(value), updatedAt: new Date().toISOString() })
}
