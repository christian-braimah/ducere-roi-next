import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isServiceAreaCity } from '../src/lib/server/qualifiedLead.ts'

describe('isServiceAreaCity', () => {
  it('matches Orange County and Clark County cities in the right state', () => {
    assert.equal(isServiceAreaCity('Irvine', 'California'), true)
    assert.equal(isServiceAreaCity('Henderson', 'Nevada'), true)
    assert.equal(isServiceAreaCity('Las Vegas', 'Nevada'), true)
  })

  it('ignores namesakes in other states', () => {
    assert.equal(isServiceAreaCity('Orange', 'Texas'), false)
    assert.equal(isServiceAreaCity('Henderson', 'Kentucky'), false)
  })

  it('ignores cities outside the area', () => {
    assert.equal(isServiceAreaCity('Los Angeles', 'California'), false)
    assert.equal(isServiceAreaCity('(not set)', '(not set)'), false)
  })
})
