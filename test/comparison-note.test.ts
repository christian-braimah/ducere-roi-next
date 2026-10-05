import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { comparisonLabel, comparisonNote } from '../src/lib/monthRange.ts'

describe('comparisonNote', () => {
  it('names the previous quarter for a finished quarter', () => {
    assert.equal(
      comparisonNote({ from: '2026-07-01', to: '2026-09-30' }, true, '2026-10-05'),
      'Changes compare with Apr-01-2026 to Jun-30-2026, the previous quarter.',
    )
  })

  it('explains the like-for-like window for a running month', () => {
    assert.equal(
      comparisonNote({ from: '2026-10-01', to: '2026-10-31' }, true, '2026-10-05'),
      'Changes compare with Sep-01-2026 to Sep-05-2026: the first 5 days of the previous month, to match the 5 so far.',
    )
  })

  it('says when a range has nothing to compare with', () => {
    assert.match(comparisonNote({ from: '2026-01-01', to: '2026-10-05' }, false, '2026-10-05'), /no one previous period/)
  })

  it('says when the previous period failed to load', () => {
    assert.match(comparisonNote({ from: '2026-07-01', to: '2026-09-30' }, false, '2026-10-05'), /could not be loaded/)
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
