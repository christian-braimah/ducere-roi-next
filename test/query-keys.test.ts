import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { queryKeys } from '../src/lib/queryKeys.ts'

const q3 = { from: '2026-07-01', to: '2026-09-30' }
const q2 = { from: '2026-04-01', to: '2026-06-30' }

// Prefix matching, as invalidateQueries({ queryKey }) does.
function startsWith(key: readonly unknown[], prefix: readonly unknown[]) {
  return prefix.every((part, i) => key[i] === part)
}

describe('queryKeys', () => {
  it('builds the same key for the same project and range (stable across renders and the sidebar prefetch)', () => {
    assert.deepEqual(queryKeys.websiteMetrics('p1', q3), queryKeys.websiteMetrics('p1', { ...q3 }))
    assert.deepEqual(queryKeys.advertising('p1', q3), ['metrics', 'p1', 'advertising', '2026-07-01', '2026-09-30'])
  })

  it('keeps projects, ranges and pages apart', () => {
    assert.notDeepEqual(queryKeys.websiteMetrics('p1', q3), queryKeys.websiteMetrics('p2', q3))
    assert.notDeepEqual(queryKeys.websiteMetrics('p1', q3), queryKeys.websiteMetrics('p1', q2))
    assert.notDeepEqual(queryKeys.websiteMetrics('p1', q3), queryKeys.advertising('p1', q3))
    assert.notDeepEqual(queryKeys.linkedinImports('p1'), queryKeys.emailImport('p1'))
    assert.notDeepEqual(queryKeys.linkedinImports('p1'), queryKeys.linkedinImports('p2'))
  })

  it('leaves the ID token out of every key', () => {
    const keys = [
      queryKeys.websiteMetrics('p1', q3),
      queryKeys.advertising('p1', q3),
      queryKeys.linkedinImports('p1'),
      queryKeys.emailImport('p1'),
      queryKeys.webinars(),
      queryKeys.syncStatus('google-ads'),
    ]
    for (const key of keys) {
      for (const part of key) assert.ok(typeof part !== 'string' || !part.startsWith('eyJ'), `${key.join('/')}`)
    }
  })

  it('lets one invalidation reach every Website range of a project, and nothing else', () => {
    const all = queryKeys.websiteMetricsAll('p1')
    assert.ok(startsWith(queryKeys.websiteMetrics('p1', q3), all))
    assert.ok(startsWith(queryKeys.websiteMetrics('p1', q2), all))
    assert.ok(!startsWith(queryKeys.websiteMetrics('p2', q3), all))
    assert.ok(!startsWith(queryKeys.advertising('p1', q3), all))
  })

  it("doesn't collide with the leads, overview or alerts families", () => {
    assert.ok(!startsWith(queryKeys.linkedinImports('p1'), queryKeys.leads('p1')))
    assert.ok(!startsWith(queryKeys.websiteMetrics('p1', q3), queryKeys.funnels('p1')))
    assert.ok(!startsWith(queryKeys.webinars(), queryKeys.alerts('p1')))
  })
})
