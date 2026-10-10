import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createLimiter } from '../src/lib/server/concurrency.ts'

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('createLimiter', () => {
  it('never runs more than the cap at once', async () => {
    const limit = createLimiter(3)
    let running = 0
    let peak = 0
    const tasks = Array.from({ length: 20 }, (_, i) =>
      limit(async () => {
        running++
        peak = Math.max(peak, running)
        assert.ok(limit.active <= 3)
        await tick(1 + (i % 4))
        running--
        return i
      }),
    )
    await Promise.all(tasks)
    assert.equal(peak, 3)
    assert.equal(limit.active, 0)
    assert.equal(limit.pending, 0)
  })

  it("gives each caller its own task's result, in the caller's order", async () => {
    const limit = createLimiter(2)
    // Later tasks finish first, so results can't line up by accident.
    const results = await Promise.all([30, 20, 10, 5, 1].map((ms, i) => limit(() => tick(ms).then(() => `task ${i}`))))
    assert.deepEqual(results, ['task 0', 'task 1', 'task 2', 'task 3', 'task 4'])
  })

  it('starts queued tasks in the order they were asked for', async () => {
    const limit = createLimiter(1)
    const started: number[] = []
    await Promise.all([0, 1, 2, 3].map((i) => limit(async () => { started.push(i); await tick(1) })))
    assert.deepEqual(started, [0, 1, 2, 3])
  })

  it('passes a rejection to its own caller only, and frees the slot', async () => {
    const limit = createLimiter(1)
    const boom = new Error('quota exhausted')
    const outcomes = await Promise.allSettled([
      limit(async () => 'a'),
      limit(async () => {
        throw boom
      }),
      limit(async () => 'c'),
    ])
    assert.deepEqual(outcomes[0], { status: 'fulfilled', value: 'a' })
    assert.equal(outcomes[1].status, 'rejected')
    assert.equal((outcomes[1] as PromiseRejectedResult).reason, boom)
    assert.deepEqual(outcomes[2], { status: 'fulfilled', value: 'c' })
    assert.equal(limit.active, 0)
  })

  it('treats a synchronous throw like a rejection and keeps going', async () => {
    const limit = createLimiter(1)
    await assert.rejects(
      limit(() => {
        throw new TypeError('bad request')
      }),
      TypeError,
    )
    assert.equal(await limit(() => 42), 42)
    assert.equal(limit.active, 0)
  })

  it('queues beyond the cap and reports active and pending', async () => {
    const limit = createLimiter(2)
    const gates: (() => void)[] = []
    const all = Array.from({ length: 5 }, () => limit(() => new Promise<void>((resolve) => gates.push(resolve))))
    await tick(0)
    assert.equal(limit.active, 2)
    assert.equal(limit.pending, 3)
    while (gates.length) {
      gates.shift()!()
      await tick(0)
    }
    await Promise.all(all)
    assert.equal(limit.active, 0)
    assert.equal(limit.pending, 0)
  })

  it('keeps the cap and each outcome with a mix of successes and failures', async () => {
    const limit = createLimiter(5)
    let running = 0
    let peak = 0
    const outcomes = await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) =>
        limit(async () => {
          running++
          peak = Math.max(peak, running)
          await tick(i % 3)
          running--
          if (i % 4 === 0) throw new Error(`failed ${i}`)
          return i
        }),
      ),
    )
    assert.equal(peak, 5)
    outcomes.forEach((outcome, i) => {
      if (i % 4 === 0) {
        assert.equal(outcome.status, 'rejected')
        assert.equal((outcome as PromiseRejectedResult).reason.message, `failed ${i}`)
      } else {
        assert.deepEqual(outcome, { status: 'fulfilled', value: i })
      }
    })
    assert.equal(limit.active, 0)
  })

  it('rejects a cap that is not a positive integer', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) assert.throws(() => createLimiter(bad), RangeError)
  })
})
