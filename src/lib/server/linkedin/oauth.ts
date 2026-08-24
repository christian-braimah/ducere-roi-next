// LinkedIn OAuth "authorization code" flow support.
//
// Why this file exists / the core problem it solves:
// LinkedIn's OAuth callback (GET /api/integrations/linkedin/callback) is hit
// by the user's browser being redirected from linkedin.com — it is NOT an
// API call our frontend makes with an Authorization header attached. That
// means by the time the callback lands, we have no Firebase ID token and no
// normal way to know which of our users is completing the flow.
//
// The fix is the OAuth `state` parameter: buildAuthorizeUrl(uid) packs the
// calling user's uid (plus a timestamp) into `state`, HMAC-signs it with a
// server-only secret (env.linkedin.oauthStateSecret) before sending the user
// to LinkedIn, and LinkedIn is required by the OAuth spec to echo `state`
// back unchanged on the callback. verifyState(state) then re-checks the
// signature with the same secret and only trusts the embedded uid if it
// matches — this is what stands in for "verify the bearer token" on this one
// route, and it's why the route is deliberately excluded from requireAuth.
//
// Because the signature uses a secret only this server knows, an attacker
// cannot forge a `state` value that claims a different uid, and
// crypto.timingSafeEqual (below) prevents leaking the correct signature one
// byte at a time via response-time side channels.
//
// exchangeCodeForToken(code) is the separate, standard step of trading
// LinkedIn's short-lived authorization `code` for real access/refresh
// tokens once the callback has been authenticated via `state`.
import crypto from 'crypto'
import axios from 'axios'
import { getEnv } from '../env'
import { AppError } from '../AppError'

const AUTHORIZE_URL = 'https://www.linkedin.com/oauth/v2/authorization'
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken'
// A signed `state` value stays valid for at most 10 minutes after it's
// minted. This bounds the window in which a captured/leaked `state` (e.g.
// from a browser history entry, proxy log, or referrer header) could be
// replayed against the callback to impersonate that user's OAuth
// connection — after 10 minutes verifyState() rejects it outright even
// though the signature itself is still valid forever.
const STATE_MAX_AGE_MS = 10 * 60 * 1000 // 10 minutes — replay protection

// LinkedIn Marketing API scopes needed to read ad account spend/engagement.
// Kept minimal for this pass; extend as sync logic is built out.
const SCOPES = ['r_ads', 'r_ads_reporting', 'r_organization_social']

type TokenResponse = { access_token: string; scope?: string; [key: string]: unknown }

// HMAC-SHA256 over the base64url-encoded payload, keyed by a secret that
// only this server has (env.linkedin.oauthStateSecret). Anyone can read the
// payload (it's just base64, not encrypted) but only holders of the secret
// can produce a signature that verifyState() will accept.
function sign(payload: string): Buffer {
  return crypto.createHmac('sha256', getEnv().linkedin.oauthStateSecret).update(payload).digest()
}

// Builds the URL we redirect the browser to at
// POST /api/integrations/linkedin/connect. Embeds `uid` + a mint timestamp
// into the signed `state` param so the callback (which has no auth header)
// can later recover "which user requested this" safely.
export function buildAuthorizeUrl(uid: string): string {
  const payload = JSON.stringify({ uid, ts: Date.now() })
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url')
  const signature = sign(payloadB64).toString('base64url')
  const state = `${payloadB64}.${signature}`

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: getEnv().linkedin.clientId,
    redirect_uri: getEnv().linkedin.redirectUri,
    state,
    scope: SCOPES.join(' '),
  })

  return `${AUTHORIZE_URL}?${params.toString()}`
}

// Validates a `state` value returned by LinkedIn on the OAuth callback and
// returns the uid it was minted for, or throws a 400 AppError for any kind
// of tampering, malformed input, or expiry. This is the single choke point
// that makes it safe to trust `state` as a stand-in for authentication on a
// route that can't carry a bearer token — every failure mode below (bad
// shape, bad base64, bad signature, expired) is treated as "reject", never
// "fall back to some default uid".
export function verifyState(state: unknown): string {
  if (typeof state !== 'string' || !state.includes('.')) {
    throw new AppError(400, 'Invalid OAuth state')
  }

  const [payloadB64, signatureB64] = state.split('.')
  if (!payloadB64 || !signatureB64) {
    throw new AppError(400, 'Invalid OAuth state')
  }

  const expectedSignature = sign(payloadB64)

  let providedSignature: Buffer
  try {
    providedSignature = Buffer.from(signatureB64, 'base64url')
  } catch {
    throw new AppError(400, 'Invalid OAuth state')
  }

  // crypto.timingSafeEqual (rather than `===` or Buffer.equals) prevents a
  // timing attack where an attacker could infer the correct signature byte
  // by byte from how long the comparison takes to fail. The length check
  // first is safe because it doesn't compare secret-derived bytes, just
  // buffer sizes.
  if (
    providedSignature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(providedSignature, expectedSignature)
  ) {
    throw new AppError(400, 'Invalid OAuth state')
  }

  let payload: { uid?: unknown; ts?: unknown }
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch {
    throw new AppError(400, 'Invalid OAuth state')
  }

  if (!payload || typeof payload.uid !== 'string' || typeof payload.ts !== 'number') {
    throw new AppError(400, 'Invalid OAuth state')
  }

  if (Date.now() - payload.ts > STATE_MAX_AGE_MS) {
    // Signature is valid but the state is stale — see STATE_MAX_AGE_MS
    // above for why this window exists.
    throw new AppError(400, 'Invalid OAuth state')
  }

  return payload.uid
}

// Standard OAuth "authorization code" -> access/refresh token exchange,
// called by the callback handler after verifyState() has already confirmed
// which user initiated the flow. `code` is single-use and short-lived on
// LinkedIn's side, independent of our own `state` replay window.
export async function exchangeCodeForToken(code: string): Promise<TokenResponse> {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: getEnv().linkedin.clientId,
    client_secret: getEnv().linkedin.clientSecret,
    redirect_uri: getEnv().linkedin.redirectUri,
  })

  try {
    const res = await axios.post(TOKEN_URL, params.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    return res.data
  } catch {
    throw new AppError(400, 'Failed to exchange LinkedIn authorization code')
  }
}
