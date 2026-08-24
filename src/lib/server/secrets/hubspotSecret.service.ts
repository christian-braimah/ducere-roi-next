// Thin wrapper naming the HubSpot secret specifically, on top of
// ../secretManager.ts (env.hubspotSecretName). Keeps callers from needing to
// know the actual secret name / plumb it through every call site.
//
// This is the only place the HubSpot private-app API key is read from or
// written to — it never passes through Firestore and is never included in
// any API response. server/hubspot/client.ts calls getHubspotToken() to
// build an authenticated axios client per-request rather than caching the
// key in memory, so a rotated/revoked key takes effect on the very next
// call.
import { getSecret, putSecret } from '../secretManager'
import { getEnv } from '../env'

export async function getHubspotToken(): Promise<string> {
  return getSecret(getEnv().hubspotSecretName)
}

export async function setHubspotToken(value: string): Promise<void> {
  return putSecret(getEnv().hubspotSecretName, value)
}
