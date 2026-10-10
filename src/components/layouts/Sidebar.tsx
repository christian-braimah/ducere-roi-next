'use client'

import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient, type FetchQueryOptions, type QueryKey } from '@tanstack/react-query'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Bell, ChevronsUpDown, Globe, LayoutDashboard, LogOut, Mail, Megaphone, Share2, Users, Video } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useProject } from '@/context/ProjectContext'
import {
  advertisingInsightsOptions,
  emailImportOptions,
  linkedinImportsOptions,
  overviewOptions,
  periodFunnelOptions,
  queryKeys,
  useAlerts,
  useAwaitingCount,
  webinarsOptions,
  websiteMetricsOptions,
} from '@/hooks/useApiQueries'
import { getMonthLeads } from '@/services/overviewService'
import { reportingToday, urlRangeOrDefault, type MonthRange } from '@/lib/monthRange'
import { defaultPeriod } from '@/lib/overviewPeriods'
import { createHoverIntent, failedRecently } from '@/lib/prefetch'
import { DucereLogo } from '@/components/brand/DucereLogo'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar as SidebarPrimitive,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from '@/components/ui/sidebar'

type NavEntry = {
  label: string
  to: string
  icon: ReactNode
  end?: boolean
  /** Carries the current ?from=&to= date range along (see useUrlDateRange). */
  sharesPeriod?: boolean
  /** A count shown beside the label, e.g. leads awaiting review. */
  badge?: number
  /** What the count is, for screen readers, e.g. "awaiting review". */
  badgeLabel?: string
  /**
   * Starts loading the page's main data on hover or focus, so it's often
   * ready on click: what the page first shows for `range`, the period its
   * link carries (or the default). Reads only, nothing with side effects.
   */
  prefetch?: (range: MonthRange) => void
}

type HoverIntent = ReturnType<typeof createHoverIntent>

// The firm-wide pages, then each marketing channel under a "Channels" heading.
const mainItems: NavEntry[] = [
  { label: 'Overview', to: '/', end: true, icon: <LayoutDashboard /> },
  { label: 'Leads', to: '/leads', icon: <Users /> },
]

// Kept apart, near the bottom: what needs attention.
const alertsItem: NavEntry = { label: 'Alerts', to: '/alerts', icon: <Bell /> }

const channelItems: NavEntry[] = [
  { label: 'Website', to: '/website', sharesPeriod: true, icon: <Globe /> },
  { label: 'Social', to: '/social', sharesPeriod: true, icon: <Share2 /> },
  { label: 'Email', to: '/email', sharesPeriod: true, icon: <Mail /> },
  { label: 'Webinars', to: '/webinars', sharesPeriod: true, icon: <Video /> },
  { label: 'Advertising', to: '/ads', sharesPeriod: true, icon: <Megaphone /> },
]

// The nav links. Website, Social and Advertising links keep the current
// date range (`query`, e.g. "from=2026-07-01&to=2026-09-30") so moving
// between them keeps the period; Overview has its own month picker.
function NavItems({
  items,
  pathname,
  query,
  range,
  intent,
}: {
  items: NavEntry[]
  pathname: string
  query: string
  range: MonthRange
  intent: HoverIntent
}) {
  // On phones the nav is a drawer: following a link closes it (the drawer
  // hands focus back to its menu button), so the page isn't left covered.
  const { isMobile, setOpenMobile } = useSidebar()
  const closeDrawer = isMobile ? () => setOpenMobile(false) : undefined
  return items.map((item) => {
    const isActive = item.end ? pathname === item.to : pathname.startsWith(item.to)
    const prefetch = item.prefetch
    const run = prefetch ? () => prefetch(range) : null
    return (
      <SidebarMenuItem key={item.to}>
        <SidebarMenuButton
          isActive={isActive}
          className="h-9 rounded-lg px-2.5 text-sidebar-foreground/80 hover:text-sidebar-foreground data-active:bg-[#edf7ff] data-active:font-semibold data-active:text-primary data-active:hover:bg-[#edf7ff] data-active:hover:text-primary dark:data-active:bg-primary/15 dark:data-active:hover:bg-primary/15 [&_svg]:text-muted-foreground data-active:[&_svg]:text-primary"
          render={
            <Link
              href={item.sharesPeriod && query ? `${item.to}?${query}` : item.to}
              onMouseEnter={run ? () => intent.schedule(run) : undefined}
              onMouseLeave={run ? intent.cancel : undefined}
              onFocus={run ? () => intent.now(run) : undefined}
              onClick={closeDrawer}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          }
        />
        {item.badge ? (
          <SidebarMenuBadge
            aria-label={`${item.badge} ${item.badgeLabel ?? ''}`.trim()}
            className="top-2 right-2 rounded-full bg-caution px-1.5 text-caution-foreground peer-data-active/menu-button:text-caution-foreground"
          >
            {item.badge}
          </SidebarMenuBadge>
        ) : null}
      </SidebarMenuItem>
    )
  })
}


// Reads the range from the URL. useSearchParams needs a Suspense boundary
// when pages are prerendered; until it resolves, plain links are shown.
// The range a link's page will load: the one it carries, read the same way
// the page reads it (lib/monthRange.ts urlRangeOrDefault).
function NavItemsWithPeriod({ items, pathname, intent }: { items: NavEntry[]; pathname: string; intent: HoverIntent }) {
  const searchParams = useSearchParams()
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const query = from && to ? new URLSearchParams({ from, to }).toString() : ''
  return <NavItems items={items} pathname={pathname} query={query} range={urlRangeOrDefault(from, to)} intent={intent} />
}

function NavGroup({ items, pathname, intent }: { items: NavEntry[]; pathname: string; intent: HoverIntent }) {
  return (
    <SidebarMenu className="gap-1">
      <Suspense
        fallback={<NavItems items={items} pathname={pathname} query="" range={urlRangeOrDefault(null, null)} intent={intent} />}
      >
        <NavItemsWithPeriod items={items} pathname={pathname} intent={intent} />
      </Suspense>
    </SidebarMenu>
  )
}

// After a failed read (e.g. a source that isn't connected), hovering its
// link doesn't ask again for this long; the page itself still does.
const FAILED_PREFETCH_PAUSE_MS = 5 * 60_000

export default function Sidebar() {
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  const email = user?.email ?? ''
  // This month's leads awaiting review. Shared with the Leads page's data,
  // so it changes as soon as a lead is marked.
  const awaiting = useAwaitingCount().data?.count ?? 0
  const queryClient = useQueryClient()
  const { idToken } = useAuth()
  const { currentProject } = useProject()
  // One pending hover at a time for the whole sidebar (lib/prefetch.ts).
  const [intent] = useState(() => createHoverIntent())
  useEffect(() => intent.cancel, [intent])

  // A fresh answer (within the query's staleTime) isn't asked again, and a
  // read already on its way is shared, both by prefetchQuery itself.
  function prefetch<T, K extends QueryKey>(options: FetchQueryOptions<T, Error, T, K>) {
    if (failedRecently(queryClient.getQueryState(options.queryKey), Date.now(), FAILED_PREFETCH_PAUSE_MS)) return
    void queryClient.prefetchQuery(options)
  }

  // Each page's first view, and only its main reads: not the earlier
  // period, the AI overview or other extras. All are reads without side
  // effects (the month figures' GET no longer creates the month; see
  // periods.service getPeriod). Alerts needs nothing: the badge below
  // already keeps them loaded.
  const pagePrefetch: Record<string, NavEntry['prefetch']> = {
    '/': () => {
      if (!idToken || !currentProject) return
      const month = defaultPeriod('month')
      prefetch(periodFunnelOptions(idToken, currentProject.id, month))
      prefetch(overviewOptions(idToken, currentProject.id, month.key))
    },
    '/leads': () => {
      if (!idToken || !currentProject) return
      const month = reportingToday().slice(0, 7)
      prefetch({
        queryKey: queryKeys.monthLeads(currentProject.id, month),
        queryFn: () => getMonthLeads(idToken, currentProject.id, month),
      })
      // The month's costs, shown beside its leads.
      prefetch(overviewOptions(idToken, currentProject.id, month))
    },
    '/website': (range) => {
      if (!idToken || !currentProject) return
      prefetch(websiteMetricsOptions(idToken, currentProject.id, range))
    },
    '/social': () => {
      if (!idToken || !currentProject) return
      prefetch(linkedinImportsOptions(idToken, currentProject.id))
    },
    '/email': () => {
      if (!idToken || !currentProject) return
      prefetch(emailImportOptions(idToken, currentProject.id))
    },
    '/webinars': () => {
      if (!idToken) return
      prefetch(webinarsOptions(idToken))
    },
    '/ads': (range) => {
      if (!idToken || !currentProject) return
      prefetch(advertisingInsightsOptions(idToken, currentProject.id, range))
    },
  }
  const withPrefetch = (item: NavEntry): NavEntry => ({ ...item, prefetch: pagePrefetch[item.to] })
  const navItems = mainItems.map((item) =>
    withPrefetch(item.to === '/leads' ? { ...item, badge: awaiting, badgeLabel: 'awaiting review' } : item),
  )
  const channelNavItems = channelItems.map(withPrefetch)
  // Only things someone needs to do are counted, so data notices don't keep it lit.
  const actionCount = useAlerts().data?.actionCount ?? 0

  // On phones, the logo link (to the Overview) closes the drawer too.
  const { isMobile, setOpenMobile } = useSidebar()
  const closeMobileDrawer = isMobile ? () => setOpenMobile(false) : undefined

  async function handleLogout() {
    await signOut()
    router.push('/login')
  }

  return (
    <SidebarPrimitive variant="floating" collapsible="offcanvas">
      <SidebarHeader className="px-4 pt-5 pb-2">
        <Link
          href="/"
          aria-label="Ducere"
          onClick={closeMobileDrawer}
          className="inline-flex rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <DucereLogo className="h-8" />
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="px-3 pt-5 pb-3">
          <NavGroup items={navItems} pathname={pathname} intent={intent} />
        </SidebarGroup>
        <SidebarSeparator className="mx-3" />
        <SidebarGroup className="px-3 pt-3 pb-5">
          <SidebarGroupLabel className="px-2.5 text-xs font-medium tracking-widest uppercase">Channels</SidebarGroupLabel>
          <NavGroup items={channelNavItems} pathname={pathname} intent={intent} />
        </SidebarGroup>
        <SidebarGroup className="mt-auto px-3 pb-3">
          <NavGroup items={[{ ...alertsItem, badge: actionCount, badgeLabel: 'need action' }]} pathname={pathname} intent={intent} />
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="px-3 pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="rounded-lg" />}>
                <Avatar className="size-7 rounded-md">
                  <AvatarFallback className="rounded-md bg-sidebar-accent text-xs font-medium">{email.charAt(0).toUpperCase() || '?'}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{email}</span>
                  <span className="truncate text-xs text-muted-foreground">Delivered by Grayjoy Digital</span>
                </div>
                <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="min-w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Theme</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={theme ?? 'system'} onValueChange={(value) => setTheme(String(value))}>
                    <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout}>
                  <LogOut />
                  Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </SidebarPrimitive>
  )
}
