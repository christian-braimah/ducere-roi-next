import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  defaultPeriod,
  isMonthId,
  NEW_PERIOD_FIELDS,
  periodOrDefault,
  withViewedPeriod,
} from '../src/lib/server/periodDefaults.ts'

describe('defaultPeriod', () => {
  it('is an open month with nothing entered: what reading a month used to store', () => {
    assert.deepEqual(defaultPeriod('2026-10'), {
      id: '2026-10',
      status: 'open',
      investmentSet: false,
      googleAdsSet: false,
      linkedinSet: false,
    })
  })

  it('has no figures, lock or restatement', () => {
    const p = defaultPeriod('2026-10')
    for (const key of ['investment', 'mediaSpend', 'closedAt', 'unlocked', 'restated', 'qualifiedLeadCount']) {
      assert.equal(p[key], undefined, key)
    }
  })

  it("can't be changed through the shared fields", () => {
    assert.throws(() => {
      ;(NEW_PERIOD_FIELDS as Record<string, unknown>).status = 'closed'
    })
    const p = defaultPeriod('2026-10')
    p.status = 'closed'
    assert.equal(defaultPeriod('2026-10').status, 'open')
  })
})

describe('isMonthId', () => {
  it('accepts real calendar months only', () => {
    assert.equal(isMonthId('2026-01'), true)
    assert.equal(isMonthId('2026-12'), true)
    for (const bad of ['2026-13', '2026-00', '2026-1', '2026-10-01', '2026-Q3', 'all', '', '../x']) {
      assert.equal(isMonthId(bad), false, bad)
    }
  })
})

describe('periodOrDefault', () => {
  it('returns the stored month unchanged', () => {
    const stored = { id: '2026-09', status: 'closed', investment: 5000, investmentSet: true }
    assert.equal(periodOrDefault('2026-09', stored), stored)
  })

  it('reads a month with no record as the default', () => {
    assert.deepEqual(periodOrDefault('2026-10', null), defaultPeriod('2026-10'))
  })

  it("leaves anything that isn't a month as not found", () => {
    assert.equal(periodOrDefault('nope', null), null)
  })
})

describe('withViewedPeriod', () => {
  const sep = { id: '2026-09', status: 'closed' }
  const aug = { id: '2026-08', status: 'closed' }

  it('adds the viewed month when it is not stored yet, newest first', () => {
    const oct = defaultPeriod('2026-10')
    assert.deepEqual(
      withViewedPeriod([sep, aug], oct).map((p) => p.id),
      ['2026-10', '2026-09', '2026-08'],
    )
    const jul = defaultPeriod('2026-07')
    assert.deepEqual(
      withViewedPeriod([sep, aug], jul).map((p) => p.id),
      ['2026-09', '2026-08', '2026-07'],
    )
  })

  it('keeps the list as is when the month is stored', () => {
    const list = [sep, aug]
    assert.equal(withViewedPeriod(list, { id: '2026-09', status: 'open' }), list)
  })
})
