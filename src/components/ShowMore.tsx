'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'

// Rows shown at first, and added per "Show more".
export const SHOW_MORE_STEP = 8

// A long list shown 8 rows at a time. `reset` starts it from the top again,
// e.g. when a filter changes.
export function useShowMore<T>(rows: T[], step = SHOW_MORE_STEP) {
  const [count, setCount] = useState(step)
  const shown = rows.slice(0, count)
  return {
    shown,
    total: rows.length,
    remaining: rows.length - shown.length,
    showMore: () => setCount((current) => current + step),
    showLess: () => setCount(step),
    reset: () => setCount(step),
    step,
  }
}

// "Show 8 more · Show less · Showing 16 of 61", below a list from useShowMore.
export function ShowMoreFooter({
  shown,
  total,
  remaining,
  step,
  showMore,
  showLess,
}: Pick<ReturnType<typeof useShowMore>, 'total' | 'remaining' | 'step' | 'showMore' | 'showLess'> & {
  shown: unknown[]
}) {
  if (remaining <= 0 && shown.length <= step) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {remaining > 0 ? (
        <Button type="button" variant="outline" size="sm" onClick={showMore}>
          Show {Math.min(step, remaining)} more
        </Button>
      ) : null}
      {shown.length > step ? (
        <Button type="button" variant="ghost" size="sm" onClick={showLess}>
          Show less
        </Button>
      ) : null}
      <span className="text-xs text-muted-foreground">
        Showing {shown.length} of {total}
      </span>
    </div>
  )
}
