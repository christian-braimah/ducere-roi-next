// Firestore helpers for integration sync metadata, shared by the whole
// workspace.
//
// Layout: one doc, integrations/workspace, holding a map field per provider:
//
//   integrations/workspace = {
//     hubspot:         { lastSyncedAt, lastSyncResult },
//     googleAds:       { lastSyncedAt, lastSyncResult },
//     googleAnalytics: { lastSyncedAt, lastSyncResult },
//   }
//
// Whether a provider is connected is decided by server env vars (HubSpot,
// Google Ads, GA4_PROPERTY_ID), not by this doc, and no secret material ever
// lives here, only when each provider was last synced and how that went.
//
// This used to be one doc per user (integrations/{uid}); those older docs are
// left in place untouched (they're no longer read), so rolling back to a
// build that reads them still finds them.
import { getFirestore } from '../firebaseAdmin'

export type IntegrationMetadata = Record<string, unknown>

const COLLECTION = 'integrations'
export const WORKSPACE_DOC = 'workspace'

function docRef() {
  return getFirestore().collection(COLLECTION).doc(WORKSPACE_DOC)
}

// Reads one provider's metadata sub-object (e.g. the `hubspot` key).
export async function getIntegration(provider: string): Promise<IntegrationMetadata | null> {
  const snap = await docRef().get()
  if (!snap.exists) return null
  const data = snap.data() as Record<string, IntegrationMetadata>
  return data[provider] || null
}

// The whole doc (all providers at once) — backs GET /api/integrations.
export async function listIntegrations(): Promise<Record<string, unknown>> {
  const snap = await docRef().get()
  if (!snap.exists) return {}
  return snap.data() as Record<string, unknown>
}

// Writes/overwrites one provider's metadata field. `{ merge: true }` keeps
// every other provider's field already stored alongside it.
export async function setIntegration(provider: string, data: IntegrationMetadata): Promise<IntegrationMetadata> {
  await docRef().set({ [provider]: data }, { merge: true })
  return data
}
