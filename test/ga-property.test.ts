import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalizeGaPropertyId } from '../src/lib/server/workspaceConfig.ts'

describe('normalizeGaPropertyId', () => {
  it('accepts the numeric property id from GA4 Admin > Property settings', () => {
    assert.equal(normalizeGaPropertyId('123456789'), '123456789')
    assert.equal(normalizeGaPropertyId(' 123456789\n'), '123456789')
  })

  it('accepts the API form properties/123 and keeps just the number', () => {
    assert.equal(normalizeGaPropertyId('properties/123456789'), '123456789')
  })

  it('is null when unset or blank', () => {
    assert.equal(normalizeGaPropertyId(undefined), null)
    assert.equal(normalizeGaPropertyId(null), null)
    assert.equal(normalizeGaPropertyId(''), null)
    assert.equal(normalizeGaPropertyId('   '), null)
  })

  it('is null for anything that is not a property id', () => {
    // A web stream's measurement id, not the property id.
    assert.equal(normalizeGaPropertyId('G-ABC123XYZ'), null)
    // A Universal Analytics tracking id.
    assert.equal(normalizeGaPropertyId('UA-12345-1'), null)
    assert.equal(normalizeGaPropertyId('123abc'), null)
    assert.equal(normalizeGaPropertyId('-123'), null)
    assert.equal(normalizeGaPropertyId('12 34'), null)
    assert.equal(normalizeGaPropertyId('properties/'), null)
    assert.equal(normalizeGaPropertyId('properties/abc'), null)
    assert.equal(normalizeGaPropertyId('accounts/1/properties/123'), null)
  })
})
