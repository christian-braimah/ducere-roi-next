// OAuth + an authenticated axios instance for LinkedIn's versioned REST API
// (the "Community Management API" product on the developer app).
//
// Unlike HubSpot/Zoom, LinkedIn has no account-wide server credential for
// Page analytics: the token must be a member token belonging to someone with
// an ADMINISTRATOR role on the Page, obtained through 3-legged OAuth. So the
// credentials in env.ts are only the app's client id/secret; the token itself
// is minted once by a Page admin clicking Connect, then stored per workspace
// (firestore/linkedinAuth.repo.ts) and refreshed from there.
import axios, { isAxiosError, type AxiosInstance } from 'axios'
import { AppError } from '../AppError'
import { getEnv } from '../env'
import * as linkedinAuth from '../firestore/linkedinAuth.repo'

const AUTHORIZE_URL = 'https://www.linkedin.com/oauth/v2/authorization'
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken'
const API_BASE = 'https://api.linkedin.com/rest'

// The scopes asked for at the consent screen. Which names a given app is
// allowed to request depends on its product and tier, and LinkedIn rejects
// the whole flow with `unauthorized_scope_error` if even one is wrong — so
// this is overridable per deployment (LINKEDIN_SCOPES) rather than fixed in
// code. The authoritative list is the app's own Auth tab.
//
// `rw_organization_admin` is read-write because LinkedIn offers no
// read-only equivalent for Page statistics; nothing in this app ever calls
// a write endpoint, and the Standard Tier application should say exactly
// that rather than claim a read-only scope that doesn't exist.
const DEFAULT_SCOPES = ['r_organization_social', 'rw_organization_admin']

export function scopes(): string[] {
  const configured = getEnv().linkedinScopes
  return configured.length > 0 ? configured : DEFAULT_SCOPES
}

// Refresh this long before LinkedIn's stated expiry, so a token can't
// expire between being handed out and the request landing.
const EXPIRY_MARGIN_MS = 5 * 60 * 1000

export function redirectUri(): string {
  return `${getEnv().frontendUrl.replace(/\/$/, '')}/api/integrations/linkedin/callback`
}

function credentials(): { clientId: string; clientSecret: string } {
  const { linkedinClientId, linkedinClientSecret } = getEnv()
  if (!linkedinClientId || !linkedinClientSecret) {
    throw new AppError(500, 'LinkedIn is not configured (missing LINKEDIN_CLIENT_ID or LINKEDIN_CLIENT_SECRET)')
  }
  return { clientId: linkedinClientId, clientSecret: linkedinClientSecret }
}

// The Page these tokens read, as a full URN. Stored as a bare numeric id in
// env (it's what the LinkedIn admin UI shows) and widened here, since every
// analytics endpoint wants the URN form.
export function organizationUrn(): string {
  const { linkedinOrganizationId } = getEnv()
  if (!linkedinOrganizationId) {
    throw new AppError(500, 'LinkedIn is not configured (missing LINKEDIN_ORGANIZATION_ID)')
  }
  return linkedinOrganizationId.startsWith('urn:')
    ? linkedinOrganizationId
    : `urn:li:organization:${linkedinOrganizationId}`
}

export function getAuthorizeUrl(state: string): string {
  const { clientId } = credentials()
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri(),
    state,
    scope: scopes().join(' '),
  })
  return `${AUTHORIZE_URL}?${params.toString()}`
}

type TokenResponse = {
  access_token: string
  expires_in: number
  refresh_token?: string
  refresh_token_expires_in?: number
  scope?: string
}

async function postToken(body: Record<string, string>): Promise<TokenResponse> {
  const { clientId, clientSecret } = credentials()
  try {
    const { data } = await axios.post<TokenResponse>(
      TOKEN_URL,
      new URLSearchParams({ ...body, client_id: clientId, client_secret: clientSecret }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    )
    return data
  } catch (err) {
    // LinkedIn reports token failures as { error, error_description }. Its
    // own text is logged, not returned (see AppError.ts) — it can echo the
    // redirect_uri and client id back.
    const status = isAxiosError(err) ? err.response?.status : undefined
    const reason = isAxiosError(err) ? err.response?.data?.error_description || err.message : String(err)
    console.error(`LinkedIn token request failed${status ? ` (HTTP ${status})` : ''}: ${reason}`)
    throw new AppError(502, `LinkedIn authentication failed${status ? ` (HTTP ${status})` : ''}`, { upstreamStatus: status })
  }
}

function toStored(
  data: TokenResponse,
  context: { uid: string; previousRefreshToken?: string | null },
): linkedinAuth.LinkedInTokens {
  return {
    accessToken: data.access_token,
    // A refresh response doesn't always carry a new refresh token; keep the
    // existing one rather than dropping the ability to refresh again.
    refreshToken: data.refresh_token ?? context.previousRefreshToken ?? null,
    expiresAt: Date.now() + data.expires_in * 1000,
    refreshTokenExpiresAt: data.refresh_token_expires_in ? Date.now() + data.refresh_token_expires_in * 1000 : null,
    scopes: data.scope ? data.scope.split(/[,\s]+/).filter(Boolean) : scopes(),
    connectedAt: new Date().toISOString(),
    connectedBy: context.uid,
    organizationUrn: organizationUrn(),
  }
}

export async function exchangeCodeForTokens(code: string, uid: string): Promise<linkedinAuth.LinkedInTokens> {
  const data = await postToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() })
  return toStored(data, { uid })
}

// Returns a usable access token, refreshing first if it's close to expiry.
// Three distinct "not usable" cases, all surfaced as a 409 so the UI can
// tell the difference between "LinkedIn is broken" and "a Page admin needs
// to click Connect again".
async function getAccessToken(projectId: string): Promise<string> {
  const stored = await linkedinAuth.getTokens(projectId)
  if (!stored) {
    throw new AppError(409, 'LinkedIn is not connected — a Page admin needs to connect it first')
  }
  if (stored.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return stored.accessToken
  }
  if (!stored.refreshToken || (stored.refreshTokenExpiresAt && stored.refreshTokenExpiresAt < Date.now())) {
    throw new AppError(409, 'The LinkedIn connection has expired — a Page admin needs to connect it again')
  }

  const data = await postToken({ grant_type: 'refresh_token', refresh_token: stored.refreshToken })
  const refreshed = toStored(data, { uid: stored.connectedBy, previousRefreshToken: stored.refreshToken })
  await linkedinAuth.setTokens(projectId, { ...refreshed, connectedAt: stored.connectedAt })
  return refreshed.accessToken
}

export async function createLinkedInClient(projectId: string): Promise<AxiosInstance> {
  const token = await getAccessToken(projectId)
  return axios.create({
    baseURL: API_BASE,
    headers: {
      Authorization: `Bearer ${token}`,
      // Versioned APIs require both: the YYYYMM version pins the response
      // shape, and Rest.li 2.0.0 is what every /rest endpoint speaks.
      'LinkedIn-Version': getEnv().linkedinApiVersion,
      'X-Restli-Protocol-Version': '2.0.0',
    },
    timeout: 20_000,
  })
}

// LinkedIn's Rest.li query strings are NOT ordinary URL-encoded params:
// structures like timeIntervals=(timeRange:(start:1,end:2)) must keep their
// parentheses and colons literal, while a URN value inside them must be
// percent-encoded. axios' own `params` serializer mangles the former, so
// every call in sync.service.ts builds its query string by hand and passes
// it as part of the path. This helper is the one piece that must be encoded.
export function encodeUrn(urn: string): string {
  return encodeURIComponent(urn)
}

// Turns an axios failure from a LinkedIn API call into an AppError. A 401
// means the token is no longer good (revoked, or the member lost their Page
// admin role) — surfaced as "reconnect", not as a server fault.
export function asLinkedInError(err: unknown, what: string): AppError {
  if (!isAxiosError(err)) return new AppError(502, `LinkedIn request failed while reading ${what}`)
  const status = err.response?.status
  if (status === 401 || status === 403) {
    return new AppError(409, `LinkedIn refused access to ${what} — a Page admin needs to connect it again`)
  }
  const message = (err.response?.data as { message?: string } | undefined)?.message || err.message
  console.error(`LinkedIn ${what} request failed${status ? ` (HTTP ${status})` : ''}: ${message}`)
  return new AppError(502, `LinkedIn request failed while reading ${what}`, { upstreamStatus: status })
}
