// Google Secret Manager
//
// Low-level read/write access to raw secret values (HubSpot's private-app
// API key, LinkedIn OAuth tokens). This is deliberately the ONLY place in
// the API that talks to Secret Manager directly — everything else goes
// through the thin wrappers in server/secrets/*.
//
// Why these values live here and never in Firestore: Firestore documents are
// readable by anyone with the right IAM role (or a loosened security rule),
// show up in exports/backups, and any code doing a broad `snap.data()` read
// would risk exposing them. Secret Manager is IAM-gated independently of
// Firestore rules, every access is audit-logged, and old values are kept as
// prior versions rather than overwritten in place.
import { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import { getEnv } from './env'

let client: SecretManagerServiceClient | null = null

function getClient() {
  if (!client) {
    client = new SecretManagerServiceClient()
  }
  return client
}

// Fetches the latest version of a named secret's plaintext value.
export async function getSecret(secretName: string): Promise<string> {
  const name = `projects/${getEnv().gcpProjectId}/secrets/${secretName}/versions/latest`
  const [version] = await getClient().accessSecretVersion({ name })
  return version.payload?.data?.toString() ?? ''
}

// Adds a new version to an existing secret (this does NOT create the secret
// resource itself — the named secret must already exist in Secret Manager,
// e.g. provisioned by an infra bootstrap step). Secret Manager keeps prior
// versions rather than overwriting, which is also how "revoke" is
// approximated elsewhere (write an empty value as a new version).
export async function putSecret(secretName: string, value: string): Promise<void> {
  const parent = `projects/${getEnv().gcpProjectId}/secrets/${secretName}`
  await getClient().addSecretVersion({
    parent,
    payload: { data: Buffer.from(value, 'utf8') },
  })
}
