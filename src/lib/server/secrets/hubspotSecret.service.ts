// Thin wrapper naming the HubSpot secret specifically, on top of
// ../firestore/secrets.repo.ts (env.hubspotSecretName). Keeps callers from
// needing to know the actual secret name / plumb it through every call
// site.
//
// This is the only place the HubSpot private-app API key is read from or
// written to — the raw key is never included in any API response (only the
// encrypted form ever touches Firestore, see ../crypto.ts). server/
// hubspot/client.ts calls getHubspotToken() to build an authenticated axios
// client per-request rather than caching the key in memory, so a
// rotated/revoked key takes effect on the very next call.
import { getSecret, putSecret } from '../firestore/secrets.repo'
import { getEnv } from '../env'

export async function getHubspotToken(): Promise<string> {
  return getSecret(getEnv().hubspotSecretName)
}

export async function setHubspotToken(value: string): Promise<void> {
  return putSecret(getEnv().hubspotSecretName, value)
}
