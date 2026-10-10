import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { revertTimestampProblem, snapshotOf } from '../src/lib/leadOutcomeRevert.ts'

describe('snapshotOf', () => {
  it('keeps the status, reason and the original stamp', () => {
    const lead = {
      id: '42',
      outcome: 'Qualified',
      outcomeReason: null,
      outcomeUpdatedAt: '2026-07-01T10:00:00.000Z',
      outcomeUpdatedBy: 'ana@example.com',
    }
    assert.deepEqual(snapshotOf(lead), {
      outcome: 'Qualified',
      reason: null,
      outcomeUpdatedAt: '2026-07-01T10:00:00.000Z',
      outcomeUpdatedBy: 'ana@example.com',
    })
  })

  it('keeps "never updated" as null', () => {
    const snapshot = snapshotOf({ outcome: 'Not yet marked', outcomeReason: null, outcomeUpdatedAt: null, outcomeUpdatedBy: null })
    assert.equal(snapshot.outcomeUpdatedAt, null)
    assert.equal(snapshot.outcomeUpdatedBy, null)
  })
})

describe('revertTimestampProblem', () => {
  const now = new Date('2026-10-09T12:00:00.000Z')

  it('accepts null and past or present timestamps', () => {
    assert.equal(revertTimestampProblem(null, now), null)
    assert.equal(revertTimestampProblem('2026-07-01T10:00:00.000Z', now), null)
    assert.equal(revertTimestampProblem('2026-10-09T12:00:00.000Z', now), null)
  })

  it('rejects a timestamp in the future', () => {
    assert.match(revertTimestampProblem('2026-10-09T12:00:00.001Z', now) ?? '', /future/)
    assert.match(revertTimestampProblem('2027-01-01T00:00:00.000Z', now) ?? '', /future/)
  })

  it('rejects something that is not a date', () => {
    assert.match(revertTimestampProblem('yesterday', now) ?? '', /not a valid date/)
    assert.match(revertTimestampProblem('', now) ?? '', /not a valid date/)
  })
})
