// Firestore CRUD helpers for integration connection metadata.
//
// Layout choice: a single top-level collection `integrations`, one doc per
// user (doc ID = uid), holding a map field per provider:
//
//   integrations/{uid} = {
//     hubspot:  { connected: true, connectedAt, scopes, lastSyncedAt, ... },
//     linkedin: { connected: true, connectedAt, scopes, lastSyncedAt, ... },
//   }
//
// Chosen over an `integrations/{uid}/providers/{provider}` subcollection
// because "list all connected providers for this uid" is then a single doc
// read instead of a subcollection query. The actual secret material
// (HubSpot API key, LinkedIn tokens) never lives here — only connection
// status/metadata.
import { FieldValue } from 'firebase-admin/firestore'
import { getFirestore } from '../firebaseAdmin'

export type IntegrationMetadata = Record<string, unknown>

const COLLECTION = 'integrations'

function docRef(uid: string) {
  return getFirestore().collection(COLLECTION).doc(uid)
}

// Reads just one provider's metadata sub-object for a user (e.g. the
// `hubspot` key of integrations/{uid}).
export async function getIntegration(uid: string, provider: string): Promise<IntegrationMetadata | null> {
  const snap = await docRef(uid).get()
  if (!snap.exists) return null
  const data = snap.data() as Record<string, IntegrationMetadata>
  return data[provider] || null
}

// Returns the whole integrations/{uid} doc (all providers at once) — backs
// GET /api/integrations.
export async function listIntegrations(uid: string): Promise<Record<string, unknown>> {
  const snap = await docRef(uid).get()
  if (!snap.exists) return {}
  return snap.data() as Record<string, unknown>
}

// Writes/overwrites one provider's metadata field. `{ merge: true }` is
// important here: without it, `.set()` would replace the entire
// integrations/{uid} doc, wiping out any other provider's data already
// stored alongside it.
export async function setIntegration(
  uid: string,
  provider: string,
  data: IntegrationMetadata,
): Promise<IntegrationMetadata> {
  await docRef(uid).set({ [provider]: data }, { merge: true })
  return data
}

// Clears one provider's field entirely using Firestore's delete-field
// sentinel, rather than setting it to null/undefined (which would leave an
// empty-but-present field instead of removing the key).
export async function removeIntegration(uid: string, provider: string): Promise<void> {
  await docRef(uid).set({ [provider]: FieldValue.delete() }, { merge: true })
}
