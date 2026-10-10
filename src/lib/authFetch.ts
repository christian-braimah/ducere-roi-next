// Sends an authenticated API request with a current Firebase ID token.
//
// Firebase ID tokens expire after an hour. Rather than holding one token in
// React state (which goes stale), each request asks for the token at send
// time: the Firebase SDK returns its cached token, refreshing it first if it's
// about to expire. If the server still answers 401 (e.g. the token expired
// while the tab was asleep), the token is force-refreshed once and the
// request retried.
//
// Kept free of Firebase imports so it can be unit-tested; the caller supplies
// how to get a token (see services/apiClient.ts).
export type GetToken = (forceRefresh: boolean) => Promise<string | null>

export async function fetchWithFreshToken(
  doFetch: (token: string) => Promise<Response>,
  getToken: GetToken,
  fallbackToken: string,
): Promise<Response> {
  const token = (await getToken(false)) ?? fallbackToken
  const res = await doFetch(token)
  if (res.status !== 401) return res

  // One forced refresh. If it fails or yields the same token, the original
  // 401 stands (the user may have been signed out or disabled).
  const fresh = await getToken(true).catch(() => null)
  if (!fresh || fresh === token) return res
  return doFetch(fresh)
}
