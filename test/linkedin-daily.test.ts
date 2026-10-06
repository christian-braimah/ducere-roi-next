import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { postStatsInRange, sumDailyInRange } from '../src/lib/linkedinDaily.ts'

const rows = [
  { date: '2026-06-30', totalFollowers: 5 },
  { date: '2026-07-01', totalFollowers: 2 },
  { date: '2026-08-15', totalFollowers: 3 },
  { date: '2026-09-19', totalFollowers: 4 },
]

describe('LinkedIn daily sums', () => {
  it('sums the rows inside a range the export fully covers', () => {
    assert.deepEqual(sumDailyInRange(rows, 'totalFollowers', { from: '2026-07-01', to: '2026-08-31' }), { value: 5 })
  })

  it('flags a range the export only partly covers', () => {
    assert.deepEqual(sumDailyInRange(rows, 'totalFollowers', { from: '2026-07-01', to: '2026-09-30' }), {
      value: 9,
      note: 'Export covers 2026-06-30 to 2026-09-19',
    })
  })

  it('returns no value, not zero, outside the export or with no import', () => {
    assert.deepEqual(sumDailyInRange(rows, 'totalFollowers', { from: '2026-01-01', to: '2026-03-31' }), {
      value: null,
      note: 'Outside the imported export',
    })
    assert.deepEqual(sumDailyInRange(undefined, 'totalFollowers', { from: '2026-01-01', to: '2026-03-31' }), {
      value: null,
      note: 'Not imported',
    })
  })

  it('ignores rows without a parsed date and non-numeric cells', () => {
    const messy = [...rows, { date: 'Total', totalFollowers: 999 }, { date: '2026-07-02', totalFollowers: 'n/a' }]
    assert.equal(sumDailyInRange(messy, 'totalFollowers', { from: '2026-07-01', to: '2026-08-31' }).value, 5)
  })
})

describe('postStatsInRange', () => {
  const daily = [{ date: '2026-07-01', impressionsTotal: 10 }, { date: '2026-09-30', impressionsTotal: 10 }]
  const posts = [
    { createdDate: '2026-07-05', impressions: 300, likes: 6, comments: 2, reposts: 1 },
    { createdDate: '2026-08-10', impressions: 100, likes: 2, comments: 0, reposts: 1 },
    { createdDate: '2026-10-02', impressions: 50 },
  ]

  it('counts posts and averages impressions and engagement', () => {
    const stats = postStatsInRange(posts, daily, { from: '2026-07-01', to: '2026-08-31' })
    assert.deepEqual(stats.posts, { value: 2 })
    assert.deepEqual(stats.impressionsPerPost, { value: 200 })
    assert.deepEqual(stats.engagementRate, { value: 3 })
  })

  it('flags a range reaching the export end as still collecting', () => {
    const stats = postStatsInRange(posts, daily, { from: '2026-07-01', to: '2026-09-30' })
    assert.equal(stats.impressionsPerPost.note, 'Recent posts are still collecting impressions')
  })

  it('is missing without a content export', () => {
    assert.equal(postStatsInRange(posts, undefined, { from: '2026-07-01', to: '2026-09-30' }).posts.value, null)
  })
})
