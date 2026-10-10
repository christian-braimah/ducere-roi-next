'use client'

import { usePathname } from 'next/navigation'
import { usePageHeaderState } from '../../context/PageHeaderContext'

// Each route's title, shown before its page has published one (pages set
// theirs in an effect, which runs after the first paint).
const ROUTE_TITLES: { prefix: string; title: string }[] = [
  { prefix: '/website', title: 'Website' },
  { prefix: '/social', title: 'Social' },
  { prefix: '/email', title: 'Email' },
  { prefix: '/ads', title: 'Advertising' },
  { prefix: '/leads', title: 'Leads' },
  { prefix: '/webinars', title: 'Webinars' },
  { prefix: '/alerts', title: 'Alerts' },
]

export function routeTitle(pathname: string): string {
  if (pathname === '/') return 'Overview'
  return ROUTE_TITLES.find((route) => pathname.startsWith(route.prefix))?.title ?? ''
}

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
  const { title: publishedTitle, actions, meta } = usePageHeaderState()
  const pathname = usePathname() ?? '/'
  const title = publishedTitle || routeTitle(pathname)

  return (
    <header className="bg-background pt-4 md:pt-8">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 md:px-6">
        <div className="flex min-w-0 flex-col gap-2">
          {/* On phones the sticky top bar already shows the title, so the h1
              stays for screen readers but isn't drawn twice. */}
          <h1 className="text-[1.75rem] leading-none font-semibold tracking-tight max-md:sr-only md:text-[2rem]">{title}</h1>
          {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
        </div>
        {actions ? (
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-end gap-2 md:w-auto">
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  )
}
