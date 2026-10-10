// The sidebar's hover/focus prefetch (components/layouts/Sidebar.tsx): a
// short hover delay, so sweeping the pointer down the nav asks nothing,
// and a pause after a failed read, so an unconnected source isn't asked
// again on every hover. A fresh answer is skipped by TanStack Query itself
// (prefetchQuery with the page's staleTime), and a read already on its way
// is shared. Kept free of imports so the tests can load it directly.

/** How long the pointer must rest on a link before its page's data is asked for. */
export const HOVER_PREFETCH_DELAY_MS = 100

type Timers = {
  set: (run: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

// One pending prefetch at a time: hovering a link schedules its prefetch,
// leaving it (or hovering another) cancels it, and focus (keyboard) runs it
// at once.
export function createHoverIntent(delayMs = HOVER_PREFETCH_DELAY_MS, timers: Timers = realTimers) {
  let pending: unknown = null
  function cancel() {
    if (pending != null) timers.clear(pending)
    pending = null
  }
  return {
    schedule(run: () => void) {
      cancel()
      pending = timers.set(() => {
        pending = null
        run()
      }, delayMs)
    },
    now(run: () => void) {
      cancel()
      run()
    },
    cancel,
  }
}

// Whether a query's last read failed within `windowMs`: the sidebar skips
// prefetching it (the page itself still asks, and shows the error).
export function failedRecently(
  state: { status: string; errorUpdatedAt: number } | undefined,
  now: number,
  windowMs: number,
): boolean {
  return state?.status === 'error' && now - state.errorUpdatedAt < windowMs
}
