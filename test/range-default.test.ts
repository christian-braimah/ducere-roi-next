import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { comparableFigures, lastTwoQuartersRange, urlRangeOrDefault } from '../src/lib/monthRange.ts'

describe('urlRangeOrDefault', () => {
  const today = '2026-10-09'

  it("uses the URL's dates when they're valid", () => {
    assert.deepEqual(urlRangeOrDefault('2026-08-01', '2026-08-31', today), { from: '2026-08-01', to: '2026-08-31' })
  })

  it('falls back to the last two complete quarters', () => {
    const fallback = { from: '2026-04-01', to: '2026-09-30' }
    assert.deepEqual(lastTwoQuartersRange(today), fallback)
    assert.deepEqual(urlRangeOrDefault(null, null, today), fallback)
    assert.deepEqual(urlRangeOrDefault('2026-08-01', null, today), fallback)
    assert.deepEqual(urlRangeOrDefault('2026-09-01', '2026-08-01', today), fallback)
    assert.deepEqual(urlRangeOrDefault('nope', '2026-08-01', today), fallback)
  })
})

describe('comparableFigures', () => {
  const today = '2026-10-09'
  const q3 = { range: { from: '2026-07-01', to: '2026-09-30' } }
  const q2 = { range: { from: '2026-04-01', to: '2026-06-30' } }
  const aug = { range: { from: '2026-08-01', to: '2026-08-31' } }
  const jul = { range: { from: '2026-07-01', to: '2026-07-31' } }

  it('pairs a quarter with the quarter before, and a month with the month before', () => {
    assert.equal(comparableFigures(q3, q2, today), q2)
    assert.equal(comparableFigures(aug, jul, today), jul)
  })

  it("drops figures that aren't the current range's previous period", () => {
    // The new range arrived, the earlier period is still the last range's.
    assert.equal(comparableFigures(aug, q2, today), null)
    // Still showing the last range, the earlier period already the new one's.
    assert.equal(comparableFigures(q3, jul, today), null)
  })

  it('has nothing to compare for a custom range, or when either side is missing', () => {
    const custom = { range: { from: '2026-07-03', to: '2026-08-20' } }
    assert.equal(comparableFigures(custom, q2, today), null)
    assert.equal(comparableFigures(q3, null, today), null)
    assert.equal(comparableFigures(undefined, q2, today), null)
  })
})
