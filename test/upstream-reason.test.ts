import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AppError } from '../src/lib/server/AppError.ts'
import { upstreamReason } from '../src/lib/server/upstreamReason.ts'

// Shaped like an AxiosError with a response.
const httpError = (status: number, message = 'secret upstream detail') =>
  Object.assign(new Error(message), { isAxiosError: true, response: { status, data: { message } } })

describe('upstreamReason', () => {
  it('classifies upstream HTTP statuses without echoing their text', () => {
    assert.equal(upstreamReason(httpError(401)), 'access denied')
    assert.equal(upstreamReason(httpError(403)), 'access denied')
    assert.equal(upstreamReason(httpError(404)), 'not found')
    assert.equal(upstreamReason(httpError(429)), 'rate limited')
    assert.equal(upstreamReason(httpError(504)), 'timed out')
    assert.equal(upstreamReason(httpError(500)), 'service unavailable')
    assert.equal(upstreamReason(httpError(503)), 'service unavailable')
    assert.equal(upstreamReason(httpError(400)), 'request failed')
  })

  it('recognises timeouts with no response', () => {
    assert.equal(upstreamReason(Object.assign(new Error('timeout of 15000ms exceeded'), { code: 'ECONNABORTED' })), 'timed out')
    assert.equal(upstreamReason(Object.assign(new Error('x'), { code: 'ETIMEDOUT' })), 'timed out')
    assert.equal(upstreamReason(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'timed out')
  })

  it('maps gRPC codes (GA4) and numeric HTTP codes (BigQuery)', () => {
    assert.equal(upstreamReason(Object.assign(new Error('7 PERMISSION_DENIED: …'), { code: 7 })), 'access denied')
    assert.equal(upstreamReason(Object.assign(new Error('16 UNAUTHENTICATED'), { code: 16 })), 'access denied')
    assert.equal(upstreamReason(Object.assign(new Error('8 RESOURCE_EXHAUSTED'), { code: 8 })), 'rate limited')
    assert.equal(upstreamReason(Object.assign(new Error('4 DEADLINE_EXCEEDED'), { code: 4 })), 'timed out')
    assert.equal(upstreamReason(Object.assign(new Error('14 UNAVAILABLE'), { code: 14 })), 'service unavailable')
    assert.equal(upstreamReason(Object.assign(new Error('3 INVALID_ARGUMENT'), { code: 3 })), 'request failed')
    assert.equal(upstreamReason(Object.assign(new Error('Access Denied: Table x'), { code: 403 })), 'access denied')
    assert.equal(upstreamReason(Object.assign(new Error('x'), { status: 500 })), 'service unavailable')
  })

  it('uses an AppError’s recorded upstream status, else its own message', () => {
    assert.equal(upstreamReason(new AppError(502, 'Zoom request failed (HTTP 401)', { upstreamStatus: 401 })), 'access denied')
    assert.equal(upstreamReason(new AppError(404, 'Zoom request failed (HTTP 404)', { upstreamStatus: 404 })), 'not found')
    assert.equal(upstreamReason(new AppError(500, 'Zoom is not configured')), 'Zoom is not configured')
  })

  it('falls back to a generic reason for anything else', () => {
    assert.equal(upstreamReason(new Error('connect ECONNREFUSED 10.0.0.5:443')), 'request failed')
    assert.equal(upstreamReason('a string'), 'request failed')
    assert.equal(upstreamReason(null), 'request failed')
    assert.equal(upstreamReason(undefined), 'request failed')
  })
})
