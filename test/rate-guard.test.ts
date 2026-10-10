import { test } from 'node:test'
import assert from 'node:assert/strict'
import { guardLowVolumeRates, MIN_RATE_DELIVERIES } from '../src/lib/rateGuard.ts'

test('rates from fewer than 20 deliveries are left off the chart', () => {
  const points = [
    { period: '2026-08', delivered: 366, openRate: 32.4, clickRate: 2.1 },
    { period: '2026-09', delivered: 2, openRate: 100, clickRate: 50 },
    { period: '2026-10', delivered: 0, openRate: null, clickRate: null },
  ]
  const { points: guarded, excluded } = guardLowVolumeRates(points, ['openRate', 'clickRate'])
  assert.equal(MIN_RATE_DELIVERIES, 20)
  assert.equal(excluded, 1)
  assert.deepEqual(guarded[0], points[0])
  assert.equal(guarded[1].openRate, null)
  assert.equal(guarded[1].clickRate, null)
  assert.equal(guarded[1].delivered, 2)
  // An empty bucket isn't counted as excluded.
  assert.deepEqual(guarded[2], points[2])
})

test('the threshold itself is enough', () => {
  const { excluded } = guardLowVolumeRates([{ delivered: 20, openRate: 40 }], ['openRate'])
  assert.equal(excluded, 0)
})
