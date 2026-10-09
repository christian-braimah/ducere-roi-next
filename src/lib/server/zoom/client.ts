// axios instance pre-configured with the Zoom API base URL + a bearer token
// from Zoom Server-to-Server OAuth (ZOOM_ACCOUNT_ID / ZOOM_CLIENT_ID /
// ZOOM_CLIENT_SECRET, see env.ts). Same "one account-wide credential, set at
// deploy time" model as hubspot/client.ts — there's no per-user Zoom
// connection. The token never leaves the server.
import axios, { isAxiosError } from 'axios'
import { AppError } from '../AppError'
import { getEnv } from '../env'

type CachedToken = { accessToken: string; expiresAt: number }

// Zoom S2S tokens live for an hour; reuse one until shortly before it expires
// rather than requesting a fresh token on every call. Concurrent callers share
// the same in-flight request.
let cachedToken: CachedToken | null = null
let pendingToken: Promise<CachedToken> | null = null

// Refresh this long before Zoom's stated expiry, so a token can't expire
// between being handed out and the request reaching Zoom.
const EXPIRY_MARGIN_MS = 60 * 1000

async function requestAccessToken(): Promise<CachedToken> {
  const { zoomAccountId, zoomClientId, zoomClientSecret } = getEnv()
  if (!zoomAccountId || !zoomClientId || !zoomClientSecret) {
    throw new AppError(500, 'Zoom is not configured (missing ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID or ZOOM_CLIENT_SECRET)')
  }

  try {
    const { data } = await axios.post<{ access_token: string; expires_in: number }>(
      'https://zoom.us/oauth/token',
      new URLSearchParams({ grant_type: 'account_credentials', account_id: zoomAccountId }),
      { auth: { username: zoomClientId, password: zoomClientSecret } },
    )
    return { accessToken: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 }
  } catch (err) {
    // Zoom's token endpoint reports failures as { reason, error }. Surfaced as
    // a 502 (upstream failure) — the caller's own request was fine. Zoom's
    // own text is logged, not returned (see AppError.ts).
    const status = isAxiosError(err) ? err.response?.status : undefined
    const reason = isAxiosError(err) ? err.response?.data?.reason || err.message : String(err)
    console.error(`Zoom authentication failed${status ? ` (HTTP ${status})` : ''}: ${reason}`)
    throw new AppError(502, `Zoom authentication failed${status ? ` (HTTP ${status})` : ''}`, { upstreamStatus: status })
  }
}

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return cachedToken.accessToken
  }
  pendingToken ??= requestAccessToken().finally(() => {
    pendingToken = null
  })
  cachedToken = await pendingToken
  return cachedToken.accessToken
}

export async function createZoomClient() {
  const token = await getAccessToken()
  return axios.create({
    baseURL: 'https://api.zoom.us/v2',
    headers: { Authorization: `Bearer ${token}` },
  })
}

// Turns a failed Zoom API call into an AppError `withApi` can return. Zoom
// reports API errors as { code, message }; that text is logged, and the
// response only says which HTTP status Zoom gave. A 404 (unknown
// webinar/user) is passed through as a 404; anything else is an upstream
// failure (502).
export function toZoomError(err: unknown): AppError {
  if (err instanceof AppError) return err
  if (!isAxiosError(err)) {
    console.error('Zoom request failed:', err)
    return new AppError(502, 'Zoom request failed')
  }
  const status = err.response?.status
  console.error(`Zoom request failed${status ? ` (HTTP ${status})` : ''}: ${err.response?.data?.message || err.message}`)
  return new AppError(status === 404 ? 404 : 502, `Zoom request failed${status ? ` (HTTP ${status})` : ''}`, {
    upstreamStatus: status,
  })
}
