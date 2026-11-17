import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bearerToken, secretMatches, syncWindow } from '../src/lib/server/cron.ts'

test('the sync window ends today and reaches back the full span', () => {
  assert.deepEqual(syncWindow('2026-11-17', 364), { from: '2025-11-18', to: '2026-11-17' })
})

test('the window spans a leap day without drifting', () => {
  assert.deepEqual(syncWindow('2024-03-01', 1), { from: '2024-02-29', to: '2024-03-01' })
})

test('a matching secret is accepted', () => {
  assert.equal(secretMatches('s3cret', 's3cret'), true)
})

test('a wrong or differently-sized secret is rejected', () => {
  assert.equal(secretMatches('s3cret', 's3crex'), false)
  assert.equal(secretMatches('s3cre', 's3cret'), false)
  assert.equal(secretMatches('s3cretlonger', 's3cret'), false)
})

test('an unconfigured secret never matches, not even an empty one', () => {
  assert.equal(secretMatches('', ''), false)
  assert.equal(secretMatches('anything', ''), false)
})

test('the bearer token is read only from a well-formed header', () => {
  assert.equal(bearerToken('Bearer abc123'), 'abc123')
  assert.equal(bearerToken('bearer abc123'), '')
  assert.equal(bearerToken('abc123'), '')
  assert.equal(bearerToken(null), '')
})
