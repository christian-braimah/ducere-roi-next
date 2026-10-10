import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sourceBadge } from '../src/lib/sourceBadge.ts'

describe('sourceBadge', () => {
  it('reads as checking, without a dot, while the status loads', () => {
    assert.deepEqual(sourceBadge('GA4', { isPending: true, isError: false }), { text: 'GA4: checking', tone: 'neutral', dot: false })
  })

  it('shows a connected source as positive', () => {
    assert.deepEqual(sourceBadge('HubSpot', { isPending: false, isError: false, data: { connected: true } }), {
      text: 'HubSpot: connected',
      tone: 'positive',
      dot: true,
    })
  })

  it('shows a source that is not connected as a caution', () => {
    assert.deepEqual(sourceBadge('GA4', { isPending: false, isError: false, data: { connected: false } }), {
      text: 'GA4: not connected',
      tone: 'caution',
      dot: true,
    })
  })

  it('reads as unavailable when the check failed, even with older data', () => {
    assert.deepEqual(sourceBadge('GA4', { isPending: false, isError: true, data: { connected: true } }), {
      text: 'GA4: unavailable',
      tone: 'caution',
      dot: true,
    })
  })
})
