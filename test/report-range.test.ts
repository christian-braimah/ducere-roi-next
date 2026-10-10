import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { resolveReportRange } from '../src/lib/server/google-analytics/reportRange.ts'

describe('resolveReportRange', () => {
  const now = new Date('2026-10-09T23:30:00.000Z')

  it('passes explicit dates straight through', () => {
    assert.deepEqual(resolveReportRange({ startDate: '2026-09-01', endDate: '2026-09-30' }, now), {
      from: '2026-09-01',
      to: '2026-09-30',
    })
  })

  it('defaults to the 28 days before today, in UTC', () => {
    assert.deepEqual(resolveReportRange({}, now), { from: '2026-09-11', to: '2026-10-09' })
  })

  it('fills in only the missing end', () => {
    assert.deepEqual(resolveReportRange({ startDate: '2026-10-01' }, now), { from: '2026-10-01', to: '2026-10-09' })
    assert.deepEqual(resolveReportRange({ endDate: '2026-10-05' }, now), { from: '2026-09-11', to: '2026-10-05' })
  })

  it('treats empty strings as missing, like the original', () => {
    assert.deepEqual(resolveReportRange({ startDate: '', endDate: '' }, now), { from: '2026-09-11', to: '2026-10-09' })
  })

  it('does not change the date it is given', () => {
    const fixed = new Date(now)
    resolveReportRange({}, fixed)
    assert.equal(fixed.toISOString(), now.toISOString())
  })
})
