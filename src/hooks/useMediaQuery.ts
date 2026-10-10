'use client'

import { useCallback, useSyncExternalStore } from 'react'

// Whether a media query matches, kept up to date. False on the server; the
// pages that use this only render in the browser (after sign-in).
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

// Below Tailwind's `sm` breakpoint (640px): phones.
export function useIsPhone(): boolean {
  return useMediaQuery('(max-width: 639.98px)')
}
