import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatDate, formatMonth } from '../src/lib/formatDate.ts'

describe('formatDate', () => {
  it('formats as Mar 17 2026', () => {
    assert.equal(formatDate('2026-03-17'), 'Mar 17 2026')
    assert.equal(formatDate('2026-09-05'), 'Sep 05 2026')
  })

  it('falls back for missing or invalid dates', () => {
    assert.equal(formatDate(null), '—')
    assert.equal(formatDate(''), '—')
    assert.equal(formatDate('not a date'), '—')
  })
})

describe('formatMonth', () => {
  it('formats a month id as May 2026', () => {
    assert.equal(formatMonth('2026-05'), 'May 2026')
  })
})
