import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compareMetric } from '../src/lib/compare.ts'
import {
  currentMonthRange,
  isCalendarMonth,
  monthRangeFromId,
  previousMonthRange,
  previousPeriodId,
  recentMonthIds,
} from '../src/lib/monthRange.ts'
import {
  amountEntered,
  buildMonthTrend,
  costPer,
  resolveMediaSpend,
  toDateFigures,
} from '../src/lib/server/metrics.ts'
import { isQualifiedLead, isQualifyingCity } from '../src/lib/server/qualifiedLead.ts'

describe('qualified leads', () => {
  const complete = { city: 'Irvine', phone: '714-555-0100', email: 'a@example.com' }

  it('accepts a listed city with a phone and an email', () => {
    assert.equal(isQualifiedLead(complete), true)
    assert.equal(isQualifiedLead({ ...complete, city: '  las vegas ' }), true)
  })

  it('rejects a missing city, phone, email, or a city outside the list', () => {
    assert.equal(isQualifiedLead({ ...complete, city: '' }), false)
    assert.equal(isQualifiedLead({ ...complete, city: null }), false)
    assert.equal(isQualifiedLead({ ...complete, phone: '' }), false)
    assert.equal(isQualifiedLead({ ...complete, email: null }), false)
    assert.equal(isQualifiedLead({ ...complete, city: 'Portland' }), false)
    assert.equal(isQualifyingCity(undefined), false)
  })
})

describe('entered amounts and cost', () => {
  it('treats a saved zero as entered and an unsaved zero as missing', () => {
    assert.equal(amountEntered(0, true), true)
    assert.equal(amountEntered(0, false), false)
    assert.equal(amountEntered(0, undefined), false)
    assert.equal(amountEntered(12, false), true)
  })

  it('returns no cost when the spend or the count is missing', () => {
    assert.equal(costPer(null, 4), null)
    assert.equal(costPer(100, 0), null)
    assert.equal(costPer(100, 4), 25)
    assert.equal(costPer(0, 2), 0)
  })

  it('lets a BigQuery figure win, including zero, and names a missing side', () => {
    const fromBigQuery = resolveMediaSpend({
      bigQueryGoogleAds: 0,
      manualGoogleAds: 50,
      manualGoogleAdsSet: true,
      linkedin: 10,
      linkedinSet: true,
    })
    assert.deepEqual(fromBigQuery, {
      amount: 10,
      googleAds: 0,
      linkedin: 10,
      googleSource: 'bigquery',
      note: null,
    })

    const manualZero = resolveMediaSpend({
      bigQueryGoogleAds: null,
      manualGoogleAds: 0,
      manualGoogleAdsSet: true,
      linkedin: undefined,
      linkedinSet: false,
    })
    assert.equal(manualZero.amount, 0)
    assert.equal(manualZero.googleSource, 'manual')
    assert.equal(manualZero.note, 'LinkedIn Ads spend not entered')

    const linkedinOnly = resolveMediaSpend({
      bigQueryGoogleAds: null,
      manualGoogleAds: 0,
      manualGoogleAdsSet: false,
      linkedin: 20,
      linkedinSet: false,
    })
    assert.equal(linkedinOnly.amount, 20)
    assert.equal(linkedinOnly.googleAds, null)
    assert.equal(linkedinOnly.note, 'Google Ads spend not entered')

    const none = resolveMediaSpend({
      bigQueryGoogleAds: null,
      manualGoogleAds: 0,
      manualGoogleAdsSet: false,
      linkedin: 0,
      linkedinSet: false,
    })
    assert.equal(none.amount, null)
    assert.equal(none.note, 'Not entered')
  })
})

describe('month trend and to-date cost', () => {
  const periods = [
    { id: '2026-08', investment: 0, investmentSet: false },
    { id: '2026-09', investment: 0, investmentSet: true },
  ]
  const marks = [
    { outcome: 'Became client', outcomeUpdatedAt: '2026-08-15T00:00:00.000Z' },
    { outcome: 'Became client', outcomeUpdatedAt: '2026-09-02T00:00:00.000Z' },
    { outcome: 'In conversation', outcomeUpdatedAt: '2026-09-03T00:00:00.000Z' },
  ]

  it('leaves an unentered month blank and counts clients by the month they were marked', () => {
    assert.deepEqual(buildMonthTrend(periods, marks, ['2026-08', '2026-09']), [
      { month: '2026-08', investment: null, clientsWon: 1 },
      { month: '2026-09', investment: 0, clientsWon: 1 },
    ])
  })

  it('costs a client from entered months only', () => {
    const figures = toDateFigures(periods, 2)
    assert.equal(figures.investment, 0)
    assert.equal(figures.costPerClient, 0)
    assert.equal(figures.monthsEntered, 1)
    assert.equal(figures.monthsMissing, 1)

    const empty = toDateFigures([{ id: '2026-08', investment: 0 }], 3)
    assert.equal(empty.investment, null)
    assert.equal(empty.costPerClient, null)
    assert.equal(empty.monthsMissing, 1)

    assert.equal(toDateFigures([{ id: '2026-09', investment: 100, investmentSet: true }], 0).costPerClient, null)
  })
})

describe('month comparison', () => {
  it('hides the badge when either side is missing', () => {
    assert.equal(compareMetric(null, 10, 'count', 'upIsGood'), null)
    assert.equal(compareMetric(10, null, 'usd', 'neutral'), null)
  })

  it('colours a falling cost as good and leaves spend uncoloured', () => {
    const cost = compareMetric(80, 100, 'usd', 'downIsGood')
    assert.equal(cost?.direction, 'down')
    assert.equal(cost?.good, true)
    assert.equal(cost?.display, '−20%')

    const spend = compareMetric(100, 80, 'usd', 'neutral')
    assert.equal(spend?.good, null)
    assert.equal(spend?.display, '+25%')
  })

  it('shows the absolute change when the previous figure is zero', () => {
    const change = compareMetric(3, 0, 'count', 'upIsGood')
    assert.equal(change?.pct, null)
    assert.equal(change?.display, '+3')
    assert.equal(change?.good, true)
  })
})

describe('calendar months', () => {
  const september = new Date(Date.UTC(2026, 8, 29))

  it('uses the UTC calendar month Overview already uses', () => {
    assert.deepEqual(currentMonthRange(september), { from: '2026-09-01', to: '2026-09-30' })
    assert.deepEqual(currentMonthRange(new Date(Date.UTC(2024, 1, 10))), { from: '2024-02-01', to: '2024-02-29' })
    assert.deepEqual(monthRangeFromId('2026-01'), { from: '2026-01-01', to: '2026-01-31' })
  })

  it('compares a full month with the month before it', () => {
    assert.equal(isCalendarMonth('2026-09-01', '2026-09-30'), true)
    assert.equal(isCalendarMonth('2026-09-01', '2026-09-15'), false)
    assert.equal(previousMonthRange('2026-09-01', '2026-09-15'), null)
    assert.deepEqual(previousMonthRange('2026-03-01', '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' })
    assert.equal(previousPeriodId('2026-01'), '2025-12')
    assert.deepEqual(recentMonthIds(3, september), ['2026-07', '2026-08', '2026-09'])
  })
})

describe('compareMetric for rates', () => {
  it('reports a rate change in percentage points', () => {
    const change = compareMetric(7.1, 6.6, 'percent', 'upIsGood')
    assert.equal(change?.display, '+0.5 pts')
    assert.equal(change?.direction, 'up')
    assert.equal(change?.good, true)
  })

  it('does not round small rate changes away', () => {
    assert.equal(compareMetric(6.55, 6.62, 'percent', 'upIsGood')?.display, '−0.1 pts')
  })

  it('treats an unchanged rate as flat', () => {
    assert.equal(compareMetric(6.6, 6.6, 'percent', 'upIsGood')?.direction, 'flat')
  })
})

describe('compareMetric for cents and ratios', () => {
  it('keeps cents when judging a cost per click', () => {
    assert.equal(compareMetric(2.4, 2.13, 'usdCents', 'downIsGood')?.direction, 'up')
    assert.equal(compareMetric(2.13, 9.56, 'usdCents', 'downIsGood')?.good, true)
  })

  it('keeps one decimal for ratios', () => {
    assert.equal(compareMetric(0.6, 0.5, 'ratio', 'upIsGood')?.direction, 'up')
  })
})
