import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createHoverIntent, failedRecently, HOVER_PREFETCH_DELAY_MS } from '../src/lib/prefetch.ts'

// Hand-driven timers: `tick(ms)` runs whatever is due.
function fakeTimers() {
  let now = 0
  let nextId = 1
  const queue = new Map<number, { at: number; run: () => void }>()
  return {
    timers: {
      set: (run: () => void, ms: number) => {
        const id = nextId++
        queue.set(id, { at: now + ms, run })
        return id
      },
      clear: (handle: unknown) => {
        queue.delete(handle as number)
      },
    },
    tick(ms: number) {
      now += ms
      for (const [id, t] of [...queue]) {
        if (t.at <= now) {
          queue.delete(id)
          t.run()
        }
      }
    },
    pending: () => queue.size,
  }
}

describe('createHoverIntent', () => {
  it('waits for the pointer to rest before prefetching', () => {
    const clock = fakeTimers()
    const intent = createHoverIntent(100, clock.timers)
    let runs = 0
    intent.schedule(() => runs++)
    clock.tick(99)
    assert.equal(runs, 0)
    clock.tick(1)
    assert.equal(runs, 1)
  })

  it('asks nothing when the pointer only passes over a link', () => {
    const clock = fakeTimers()
    const intent = createHoverIntent(100, clock.timers)
    const ran: string[] = []
    intent.schedule(() => ran.push('website'))
    clock.tick(40)
    intent.cancel()
    clock.tick(500)
    assert.deepEqual(ran, [])
  })

  it('keeps only the latest link when sweeping down the nav', () => {
    const clock = fakeTimers()
    const intent = createHoverIntent(100, clock.timers)
    const ran: string[] = []
    for (const page of ['website', 'social', 'email', 'webinars']) {
      intent.schedule(() => ran.push(page))
      clock.tick(30)
    }
    clock.tick(100)
    assert.deepEqual(ran, ['webinars'])
    assert.equal(clock.pending(), 0)
  })

  it('prefetches at once on focus, dropping a pending hover', () => {
    const clock = fakeTimers()
    const intent = createHoverIntent(100, clock.timers)
    const ran: string[] = []
    intent.schedule(() => ran.push('hovered'))
    intent.now(() => ran.push('focused'))
    clock.tick(200)
    assert.deepEqual(ran, ['focused'])
  })

  it('defaults to a ~100ms delay', () => {
    assert.equal(HOVER_PREFETCH_DELAY_MS, 100)
  })
})

describe('failedRecently', () => {
  const window = 5 * 60_000
  it('holds off after a failure, for a while', () => {
    assert.equal(failedRecently({ status: 'error', errorUpdatedAt: 1_000 }, 1_000 + 60_000, window), true)
    assert.equal(failedRecently({ status: 'error', errorUpdatedAt: 1_000 }, 1_000 + window, window), false)
  })

  it('never holds off a query that has not failed (or was never asked)', () => {
    assert.equal(failedRecently(undefined, 10, window), false)
    assert.equal(failedRecently({ status: 'success', errorUpdatedAt: 5 }, 10, window), false)
    assert.equal(failedRecently({ status: 'pending', errorUpdatedAt: 0 }, 10, window), false)
  })
})
