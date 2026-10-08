import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { coverageOf, noCoverageNote, partialCoverageNote } from '../src/lib/server/google-ads/coverage.ts'

const coverage = { from: '2026-09-14', to: '2026-10-04' }

describe('coverageOf', () => {
  it('is all when the range sits inside the export', () => {
    assert.equal(coverageOf({ from: '2026-10-01', to: '2026-10-31' }, coverage), 'all')
  })

  it('is part when the range starts before the export', () => {
    assert.equal(coverageOf({ from: '2026-07-01', to: '2026-09-30' }, coverage), 'part')
  })

  it('is none when the range ends before the export', () => {
    assert.equal(coverageOf({ from: '2026-04-01', to: '2026-06-30' }, coverage), 'none')
  })

  it('treats an unknown export window as covered', () => {
    assert.equal(coverageOf({ from: '2026-04-01', to: '2026-06-30' }, null), 'all')
  })
})

describe('coverage notes', () => {
  it('name the first exported day', () => {
    assert.equal(partialCoverageNote(coverage), 'Google Ads data from Sep 14 2026 only')
    assert.equal(noCoverageNote(coverage), 'No Google Ads data before Sep 14 2026')
  })
})
