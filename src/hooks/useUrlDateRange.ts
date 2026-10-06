'use client'

import { useCallback, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { lastTwoQuartersRange, parseRangeParams, type MonthRange } from '@/lib/monthRange'

// The Website, Social and Advertising pages' date range, kept in the URL
// (?from=2026-07-01&to=2026-09-30) so it survives moving between those pages,
// reloads, the back button, and shared links. No (or invalid) params means
// the last two complete quarters.
export function useUrlDateRange(): { range: MonthRange; setRange: (next: MonthRange) => void } {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const from = searchParams.get('from')
  const to = searchParams.get('to')

  const range = useMemo(() => parseRangeParams(from, to) ?? lastTwoQuartersRange(), [from, to])

  // A new history entry per change, so Back returns to the previous range.
  const setRange = useCallback(
    (next: MonthRange) => {
      const params = new URLSearchParams(searchParams.toString())
      params.set('from', next.from)
      params.set('to', next.to)
      router.push(`${pathname}?${params.toString()}`, { scroll: false })
    },
    [router, pathname, searchParams],
  )

  return { range, setRange }
}
