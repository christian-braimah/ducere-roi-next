import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mergePagesByHost } from '../src/lib/server/google-analytics/mergePages.ts'

const row = (hostName: string, path: string, views: number, pageTitle = 'About') => ({
  pageTitle,
  hostName,
  path,
  views,
  activeUsers: views - 1,
  events: views * 3,
  bounceRate: 0.5,
})

describe('mergePagesByHost', () => {
  it('combines www. and the bare domain for the same path', () => {
    const merged = mergePagesByHost([row('www.ducerewealth.com', '/about', 10), row('ducerewealth.com', '/about', 30)])
    assert.equal(merged.length, 1)
    assert.equal(merged[0].views, 40)
    assert.equal(merged[0].activeUsers, 38)
    assert.equal(merged[0].events, 120)
    assert.equal(merged[0].hostName, 'ducerewealth.com')
  })

  it('keeps different paths apart, and re-sorts by views', () => {
    const merged = mergePagesByHost([
      row('ducerewealth.com', '/', 20, 'Home'),
      row('www.ducerewealth.com', '/contact', 15, 'Contact'),
      row('ducerewealth.com', '/contact', 10, 'Contact'),
    ])
    assert.deepEqual(
      merged.map((p) => [p.path, p.views]),
      [['/contact', 25], ['/', 20]],
    )
  })

  it('merges title variants of one page under the busiest title', () => {
    const merged = mergePagesByHost([row('ducerewealth.com', '/team', 5, 'Old title'), row('ducerewealth.com', '/team', 9, 'Team')])
    assert.equal(merged.length, 1)
    assert.equal(merged[0].pageTitle, 'Team')
  })
})
