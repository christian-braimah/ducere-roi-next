// Firestore storage for the LinkedIn OAuth tokens behind the live Community
// Management API sync (see lib/server/linkedin/client.ts).
//
// Deliberately NOT in integrations.repo.ts: that collection is connection
// metadata keyed by uid and is read in places that return data to the
// browser. These are bearer credentials for the whole workspace's LinkedIn
// Page, so they live in their own top-level collection, keyed by project,
// and nothing here is ever included in an API response.
//
// Workspace-level rather than per-user because the Page is one shared
// asset: whichever Page admin connects it, everyone in the workspace sees
// the same figures — the same "one account-wide credential" model as
// HubSpot and Zoom, just obtained through OAuth instead of a pasted key.
import { getFirestore } from '../firebaseAdmin'

const TOKENS = 'linkedinAuth'
const STATES = 'linkedinOauthStates'

export type LinkedInTokens = {
  accessToken: string
  // LinkedIn only issues refresh tokens to apps approved for them. Without
  // one the access token simply expires (60 days) and a Page admin has to
  // reconnect — handled as a 401 from the sync, not a crash.
  refreshToken: string | null
  /** ms epoch */
  expiresAt: number
  refreshTokenExpiresAt: number | null
  scopes: string[]
  connectedAt: string
  connectedBy: string
  /** The member-visible name of the Page these tokens can read. */
  organizationUrn: string
}

export async function getTokens(projectId: string): Promise<LinkedInTokens | null> {
  const snap = await getFirestore().collection(TOKENS).doc(projectId).get()
  return snap.exists ? (snap.data() as LinkedInTokens) : null
}

export async function setTokens(projectId: string, tokens: LinkedInTokens): Promise<void> {
  await getFirestore().collection(TOKENS).doc(projectId).set(tokens)
}

export async function clearTokens(projectId: string): Promise<void> {
  await getFirestore().collection(TOKENS).doc(projectId).delete()
}

// The OAuth `state` nonce. LinkedIn's callback arrives as a plain browser
// redirect with no Firebase ID token on it, so the nonce is the only thing
// tying the callback back to the person and project that started the flow —
// it carries that binding and blocks a forged callback.
export type OauthState = { projectId: string; uid: string; createdAt: number }

const STATE_TTL_MS = 10 * 60 * 1000

export async function putState(state: string, value: OauthState): Promise<void> {
  await getFirestore().collection(STATES).doc(state).set(value)
}

// Single-use: read and delete, so a replayed callback can't mint a second
// connection. An expired nonce is treated as if it never existed.
export async function takeState(state: string): Promise<OauthState | null> {
  const ref = getFirestore().collection(STATES).doc(state)
  const snap = await ref.get()
  if (!snap.exists) return null
  await ref.delete()
  const value = snap.data() as OauthState
  return Date.now() - value.createdAt > STATE_TTL_MS ? null : value
}

// Every workspace with a LinkedIn Page connected — one doc per workspace,
// keyed by project id. The scheduled sync (api/cron/linkedin-sync) walks
// this list rather than the projects collection, so a workspace that never
// connected LinkedIn is never called on its behalf.
export async function listConnectedProjectIds(): Promise<string[]> {
  // select() with no fields fetches document ids only, never the token
  // material in the bodies.
  const snap = await getFirestore().collection(TOKENS).select().get()
  return snap.docs.map((doc) => doc.id)
}
