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
    <div className="sticky top-0 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-3 md:px-6">
      <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  )
}
