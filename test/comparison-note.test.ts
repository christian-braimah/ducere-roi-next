import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { comparisonLabel, comparisonNote, rangeSoFar } from '../src/lib/monthRange.ts'

describe('comparisonNote', () => {
  it('says nothing when the badges show (they name the comparison)', () => {
    assert.equal(comparisonNote({ from: '2026-07-01', to: '2026-09-30' }, true, '2026-10-05'), null)
  })

  it('says when a range has nothing to compare with', () => {
    assert.equal(comparisonNote({ from: '2026-01-01', to: '2026-10-05' }, false, '2026-10-05'), 'No change figures for this range.')
  })

  it('says when the previous period failed to load', () => {
    assert.equal(comparisonNote({ from: '2026-07-01', to: '2026-09-30' }, false, '2026-10-05'), 'Previous period unavailable.')
  })
})

describe('comparisonLabel', () => {
  it('names the previous quarter or month when the period is over', () => {
    assert.equal(comparisonLabel({ from: '2026-07-01', to: '2026-09-30' }, '2026-10-05'), 'vs Q2 2026')
    assert.equal(comparisonLabel({ from: '2026-09-01', to: '2026-09-30' }, '2026-10-05'), 'vs Aug 2026')
  })

  it('gives the matching days while the period runs', () => {
    assert.equal(comparisonLabel({ from: '2026-10-01', to: '2026-10-31' }, '2026-10-05'), 'vs Sep-01 – Sep-05')
  })

  it('is null without a single previous period', () => {
    assert.equal(comparisonLabel({ from: '2026-01-01', to: '2026-10-05' }, '2026-10-05'), null)
  })
})

describe('rangeSoFar', () => {
  it('stops a running range at today', () => {
    assert.equal(rangeSoFar({ from: '2026-10-01', to: '2026-10-31' }, '2026-10-05'), 'Oct-01-2026 to Oct-05-2026 (so far)')
  })

  it('shows a finished range in full', () => {
    assert.equal(rangeSoFar({ from: '2026-07-01', to: '2026-09-30' }, '2026-10-05'), 'Jul-01-2026 to Sep-30-2026')
  })
})
