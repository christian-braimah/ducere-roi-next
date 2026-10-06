import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  COMPARISON_GRACE_DAYS,
  comparableMonthRanges,
  comparablePreviousRange,
  matchPeriodPreset,
  parseRangeParams,
  granularityFor,
  bucketKeys,
  isoWeekStart,
  bucketLabel,
  periodPresets,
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

describe('quarter comparisons', () => {
  it('compares a finished quarter with the whole previous one', () => {
    assert.deepEqual(comparablePreviousRange('2026-07-01', '2026-09-30', '2026-10-05'), { from: '2026-04-01', to: '2026-06-30' })
  })

  it('compares a running quarter with the same days of the previous one', () => {
    assert.deepEqual(comparablePreviousRange('2026-10-01', '2026-12-31', '2026-10-20'), { from: '2026-07-01', to: '2026-07-20' })
  })

  it('compares Q1 with last year’s Q4', () => {
    assert.deepEqual(comparablePreviousRange('2027-01-01', '2027-03-31', '2027-04-02'), { from: '2026-10-01', to: '2026-12-31' })
  })
})

describe('periodPresets', () => {
  it('lists this year’s quarters so far, the current one marked', () => {
    const labels = periodPresets('2026-10-05').map((p) => p.label)
    assert.deepEqual(labels, ['This month', 'Last month', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026 (so far)', 'Last 2 quarters', 'Year to date'])
  })

  it('adds last year’s Q4 while Q1 is the only quarter', () => {
    const labels = periodPresets('2027-01-10').map((p) => p.label)
    assert.deepEqual(labels, ['This month', 'Last month', 'Q4 2026', 'Q1 2027 (so far)', 'Last 2 quarters', 'Year to date'])
  })

  it('covers the two complete quarters before the current one', () => {
    const range = (today: string) => periodPresets(today).find((p) => p.id === 'last-2-quarters')?.range
    assert.deepEqual(range('2026-10-06'), { from: '2026-04-01', to: '2026-09-30' })
    // Across a year boundary: in Q1 2027, Q3 and Q4 2026.
    assert.deepEqual(range('2027-01-10'), { from: '2026-07-01', to: '2026-12-31' })
    // In Q2, last year's Q4 and this year's Q1.
    assert.deepEqual(range('2027-05-15'), { from: '2026-10-01', to: '2027-03-31' })
  })

  it('recognises a range that is a preset', () => {
    assert.equal(matchPeriodPreset('2026-07-01', '2026-09-30', '2026-10-05')?.label, 'Q3 2026')
    assert.equal(matchPeriodPreset('2026-07-03', '2026-09-30', '2026-10-05'), null)
    assert.equal(matchPeriodPreset('2026-04-01', '2026-09-30', '2026-10-05')?.label, 'Last 2 quarters')
  })
})

describe('parseRangeParams', () => {
  it('accepts a valid ISO range', () => {
    assert.deepEqual(parseRangeParams('2026-07-01', '2026-09-30'), { from: '2026-07-01', to: '2026-09-30' })
  })

  it('rejects missing, malformed or backwards ranges', () => {
    assert.equal(parseRangeParams(null, '2026-09-30'), null)
    assert.equal(parseRangeParams('2026-7-1', '2026-09-30'), null)
    assert.equal(parseRangeParams('2026-13-01', '2026-13-30'), null)
    assert.equal(parseRangeParams('2026-09-30', '2026-07-01'), null)
  })
})

describe('chart buckets', () => {
  it('picks the step from the range length', () => {
    assert.equal(granularityFor('2026-10-01', '2026-10-31'), 'day')
    assert.equal(granularityFor('2026-07-01', '2026-09-30'), 'week')
    assert.equal(granularityFor('2026-01-01', '2026-10-05'), 'month')
  })

  it('lists every day, week or month in the range', () => {
    assert.deepEqual(bucketKeys('2026-10-01', '2026-10-03', 'day'), ['2026-10-01', '2026-10-02', '2026-10-03'])
    // Oct-01-2026 is a Thursday: the first week starts at the range start, then Mondays.
    assert.deepEqual(bucketKeys('2026-10-01', '2026-10-14', 'week'), ['2026-10-01', '2026-10-05', '2026-10-12'])
    assert.deepEqual(bucketKeys('2026-08-15', '2026-10-05', 'month'), ['2026-08', '2026-09', '2026-10'])
  })

  it('finds an ISO week’s Monday', () => {
    assert.equal(isoWeekStart(2026, 40), '2026-09-28')
    assert.equal(isoWeekStart(2027, 1), '2027-01-04')
  })

  it('labels buckets for axis and tooltip', () => {
    assert.equal(bucketLabel('2026-10-05', 'week', true), 'Week of Oct-05-2026')
    assert.equal(bucketLabel('2026-09', 'month', true), 'Sep 2026')
    assert.equal(bucketLabel('2026-10-03', 'day'), 'Oct-03')
  })
})
