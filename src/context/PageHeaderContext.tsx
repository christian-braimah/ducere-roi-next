'use client'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'

type PageHeaderState = {
  title: string
  actions: ReactNode | null
  /** Shown under the title, e.g. the selected period as a chip. */
  meta: ReactNode | null
}

// No title until a page publishes one; TopBar falls back to the route's
// own name meanwhile, so nothing generic flashes up on load or navigation.
const DEFAULT_STATE: PageHeaderState = { title: '', actions: null, meta: null }

// State and dispatch are split into two contexts, not one combined
// `{ state, setState }` value. `usePageHeader` (the writer, called by every
// routed page) only needs the setter — and `useState`'s setter is
// referentially stable across renders — so subscribing writers to the
// dispatch context alone means they never re-render when `state` changes.
// Only `TopBar` (the reader) subscribes to the state context. Combining
// these into one context would make writer pages re-render every time the
// state they just wrote changes, re-running their effect and calling the
// setter again — an infinite render loop.
const PageHeaderStateContext = createContext<PageHeaderState | undefined>(undefined)
const PageHeaderDispatchContext = createContext<Dispatch<SetStateAction<PageHeaderState>> | undefined>(
  undefined,
)

// Lightweight header state shared between whatever page is currently
// rendered and the persistent `TopBar` (Figma "App Shell / Top Bar"), so
// pages can set their own title/actions without prop-drilling through
// `AppShell`. Pages call `usePageHeader(title, actions)`; `TopBar` reads
// the resulting state via `usePageHeaderState`.
export function PageHeaderProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PageHeaderState>(DEFAULT_STATE)

  return (
    <PageHeaderDispatchContext.Provider value={setState}>
      <PageHeaderStateContext.Provider value={state}>{children}</PageHeaderStateContext.Provider>
    </PageHeaderDispatchContext.Provider>
  )
}

// Read-only access to the current header state, for `TopBar` to render.
export function usePageHeaderState() {
  const state = useContext(PageHeaderStateContext)
  if (state === undefined) {
    throw new Error('usePageHeaderState must be used within a PageHeaderProvider')
  }
  return state
}

function usePageHeaderDispatch() {
  const setState = useContext(PageHeaderDispatchContext)
  if (!setState) {
    throw new Error('usePageHeader must be used within a PageHeaderProvider')
  }
  return setState
}

// Called by a page to publish its title and optional right-side actions
// into the shared TopBar. Resets to the default state on unmount so
// navigating away doesn't leave a stale title/actions behind before the
// next page has had a chance to call this itself.
export function usePageHeader(title: string, actions?: ReactNode, meta?: ReactNode) {
  const setState = usePageHeaderDispatch()
  const resolvedActions = actions ?? null
  const resolvedMeta = meta ?? null

  useEffect(() => {
    setState({ title, actions: resolvedActions, meta: resolvedMeta })
    return () => {
      setState(DEFAULT_STATE)
    }
  }, [title, resolvedActions, resolvedMeta, setState])
}
