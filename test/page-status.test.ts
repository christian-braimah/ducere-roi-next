import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { errorText, isNotConnected, pageStatus } from '../src/lib/pageStatus.ts'

describe('pageStatus', () => {
  it('shows the skeleton until the first answer', () => {
    assert.equal(pageStatus({ isPending: true, isFetching: true, error: null }), 'loading')
    // Waiting for a token or project (query not enabled yet).
    assert.equal(pageStatus({ isPending: true, isFetching: false, error: null }), 'loading')
  })

  it('shows figures once loaded, including while a new range loads behind them', () => {
    assert.equal(pageStatus({ isPending: false, isFetching: false, error: null }), 'loaded')
    assert.equal(pageStatus({ isPending: false, isFetching: true, error: null }), 'loaded')
  })

  it('tells "not connected" apart from other errors', () => {
    assert.equal(pageStatus({ isPending: false, isFetching: false, error: new Error('Google Analytics not connected') }), 'not-connected')
    assert.equal(pageStatus({ isPending: false, isFetching: false, error: new Error('GA is Not Connected yet') }), 'not-connected')
    assert.equal(pageStatus({ isPending: true, isFetching: false, error: new Error('Server error') }), 'error')
  })

  it('shows the skeleton again while an errored page retries', () => {
    assert.equal(pageStatus({ isPending: true, isFetching: true, error: new Error('Server error') }), 'loading')
  })
})

describe('isNotConnected / errorText', () => {
  it('reads only Error messages', () => {
    assert.equal(isNotConnected('not connected'), false)
    assert.equal(isNotConnected(new Error('boom')), false)
    assert.equal(errorText(new Error('boom'), 'fallback'), 'boom')
    assert.equal(errorText('boom', 'fallback'), 'fallback')
  })
})
