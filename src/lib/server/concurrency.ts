// A dependency-free concurrency limiter: at most `max` tasks run at once;
// the rest wait in a queue and start in the order they were asked for. Each
// caller gets its own task's result or error, exactly as if it had run the
// task directly. Used to keep GA4 reports under the property's concurrent
// request quota (see google-analytics/client.ts).
//
// The limit is per server instance (module state), not global.

export type Limiter = {
  <T>(task: () => T | PromiseLike<T>): Promise<T>
  /** Tasks running now. */
  readonly active: number
  /** Tasks waiting for a slot. */
  readonly pending: number
}

export function createLimiter(max: number): Limiter {
  if (!Number.isInteger(max) || max < 1) throw new RangeError(`createLimiter: max must be a positive integer, got ${max}`)

  let active = 0
  const queue: (() => void)[] = []

  function startNext() {
    while (active < max && queue.length > 0) {
      active++
      queue.shift()!()
    }
  }

  function limit<T>(task: () => T | PromiseLike<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        let result: Promise<T>
        try {
          // A task that throws synchronously is treated like one that rejects.
          result = Promise.resolve(task())
        } catch (err) {
          result = Promise.reject(err)
        }
        // The slot is freed before the caller hears back, so by the time
        // its await resumes the next queued task has already started.
        const release = () => {
          active--
          startNext()
        }
        result.then(
          (value) => {
            release()
            resolve(value)
          },
          (err: unknown) => {
            release()
            reject(err)
          },
        )
      })
      startNext()
    })
  }

  return Object.defineProperties(limit, {
    active: { get: () => active },
    pending: { get: () => queue.length },
  }) as Limiter
}
