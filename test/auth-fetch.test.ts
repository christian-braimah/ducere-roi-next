import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fetchWithFreshToken, type GetToken } from '../src/lib/authFetch.ts'

// Records which tokens were sent and answers with the queued statuses.
function fakeFetch(statuses: number[]) {
  const sent: string[] = []
  const doFetch = async (token: string) => {
    sent.push(token)
    return new Response(null, { status: statuses[sent.length - 1] ?? 200 })
  }
  return { sent, doFetch }
}

// Hands out `cached` normally and `refreshed` on a forced refresh.
function fakeTokens(cached: string | null, refreshed: string | null | Error = 'fresh') {
  const calls: boolean[] = []
  const getToken: GetToken = async (force) => {
    calls.push(force)
    if (!force) return cached
    if (refreshed instanceof Error) throw refreshed
    return refreshed
  }
  return { calls, getToken }
}

describe('fetchWithFreshToken', () => {
  it('sends the current token and returns a non-401 response without retrying', async () => {
    const { sent, doFetch } = fakeFetch([200])
    const { calls, getToken } = fakeTokens('current')
    const res = await fetchWithFreshToken(doFetch, getToken, 'fallback')
    assert.equal(res.status, 200)
    assert.deepEqual(sent, ['current'])
    assert.deepEqual(calls, [false])
  })

  it('does not retry other errors', async () => {
    const { sent, doFetch } = fakeFetch([403])
    const res = await fetchWithFreshToken(doFetch, fakeTokens('current').getToken, 'fallback')
    assert.equal(res.status, 403)
    assert.deepEqual(sent, ['current'])
  })

  it('force-refreshes once on a 401 and retries with the new token', async () => {
    const { sent, doFetch } = fakeFetch([401, 200])
    const { calls, getToken } = fakeTokens('stale', 'fresh')
    const res = await fetchWithFreshToken(doFetch, getToken, 'fallback')
    assert.equal(res.status, 200)
    assert.deepEqual(sent, ['stale', 'fresh'])
    assert.deepEqual(calls, [false, true])
  })

  it('returns the second 401 rather than looping', async () => {
    const { sent, doFetch } = fakeFetch([401, 401])
    const res = await fetchWithFreshToken(doFetch, fakeTokens('stale', 'fresh').getToken, 'fallback')
    assert.equal(res.status, 401)
    assert.deepEqual(sent, ['stale', 'fresh'])
  })

  it('uses the fallback token when there is no current user', async () => {
    const { sent, doFetch } = fakeFetch([200])
    await fetchWithFreshToken(doFetch, fakeTokens(null).getToken, 'fallback')
    assert.deepEqual(sent, ['fallback'])
  })

  it('keeps the 401 when the refresh gives the same token, none, or fails', async () => {
    for (const refreshed of ['stale', null, new Error('network')]) {
      const { sent, doFetch } = fakeFetch([401])
      const res = await fetchWithFreshToken(doFetch, fakeTokens('stale', refreshed).getToken, 'fallback')
      assert.equal(res.status, 401)
      assert.deepEqual(sent, ['stale'])
    }
  })
})
