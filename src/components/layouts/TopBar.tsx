'use client'

import { usePageHeaderState } from '../../context/PageHeaderContext'

// App Shell / Top Bar — persistent header above the routed page content
// (Figma node reference: "App Shell / Top Bar"). Of the three controls the
// Figma component shows on the right (period selector, "vs baseline"
// comparison mode, attribution model), only the period/date-range control
// is backed by real functionality in this app (the backend supports
// `from`/`to` on the metrics endpoint) — the comparison-mode and
// attribution-model selectors are intentionally omitted rather than added
// as non-functional decoration. Pages publish their own title and actions
// via `usePageHeader`; this component only renders what's published.
export default function TopBar() {
  const { title, actions } = usePageHeaderState()

  return (
    <header className="sticky top-0 z-10 flex min-h-14 flex-wrap items-center justify-between gap-3 border-b bg-background/95 px-4 py-2 backdrop-blur md:px-6">
      <h1 className="text-lg font-semibold">{title}</h1>
      {actions ? (
        <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-end gap-2 md:w-auto">
          {actions}
        </div>
      ) : null}
    </header>
  )
}
