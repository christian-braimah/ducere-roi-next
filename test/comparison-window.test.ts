import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  COMPARISON_GRACE_DAYS,
  comparableMonthRanges,
  comparablePreviousRange,
  comparisonStartsOn,
  isoDateInZone,
  reportingMonthRange,
} from '../src/lib/monthRange.ts'

describe('isoDateInZone', () => {
  it('uses the local date, not UTC', () => {
    // 00:12 UTC on 1 Oct is still 30 Sep in California.
    const instant = new Date('2026-10-01T00:12:00Z')
    assert.equal(isoDateInZone(instant, 'America/Los_Angeles'), '2026-09-30')
    assert.equal(isoDateInZone(instant, 'UTC'), '2026-10-01')
  })
})

describe('comparisonStartsOn', () => {
  it('starts comparing on the 15th day of the period', () => {
    assert.equal(COMPARISON_GRACE_DAYS, 15)
    assert.equal(comparisonStartsOn('2026-10-01'), '2026-10-15')
    assert.equal(comparisonStartsOn('2027-01-01'), '2027-01-15')
  })
})

describe('comparableMonthRanges', () => {
  it('compares a running month with the same elapsed days of last month', () => {
    const { previous, elapsedDays } = comparableMonthRanges('2026-10', '2026-10-15')
    assert.equal(elapsedDays, 15)
    assert.deepEqual(previous, { from: '2026-09-01', to: '2026-09-15' })
  })

  it('clamps to the end of a shorter previous month', () => {
    const { previous } = comparableMonthRanges('2026-03', '2026-03-31')
    assert.deepEqual(previous, { from: '2026-02-01', to: '2026-02-28' })
  })

  it('compares a finished month with all of the previous one', () => {
    const { previous, elapsedDays } = comparableMonthRanges('2026-09', '2026-10-02')
    assert.equal(elapsedDays, null)
    assert.deepEqual(previous, { from: '2026-08-01', to: '2026-08-31' })
  })

  it('handles January against December', () => {
    const { previous } = comparableMonthRanges('2027-01', '2027-01-03')
    assert.deepEqual(previous, { from: '2026-12-01', to: '2026-12-03' })
  })
})

describe('comparablePreviousRange', () => {
  it('uses the like-for-like window for a calendar month', () => {
    assert.deepEqual(comparablePreviousRange('2026-10-01', '2026-10-31', '2026-10-08'), { from: '2026-09-01', to: '2026-09-08' })
  })

  it('has nothing to compare a custom range with', () => {
    assert.equal(comparablePreviousRange('2026-10-03', '2026-10-20', '2026-10-25'), null)
  })
})

describe('reportingMonthRange', () => {
  it('is still September on the evening of 30 Sep in California', () => {
    assert.deepEqual(reportingMonthRange(new Date('2026-10-01T03:00:00Z')), { from: '2026-09-01', to: '2026-09-30' })
  })
})
