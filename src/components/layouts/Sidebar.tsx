'use client'

import { Suspense, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Bell, ChevronsUpDown, Globe, LayoutDashboard, LogOut, Mail, Megaphone, Share2, Users, Video } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useProject } from '@/context/ProjectContext'
import { queryKeys, useAlerts, useAwaitingCount } from '@/hooks/useApiQueries'
import { getMonthLeads } from '@/services/overviewService'
import { reportingToday } from '@/lib/monthRange'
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
  /** Starts loading the page's data on hover or focus, so it's often ready on click. */
  prefetch?: () => void
}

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
function NavItems({ items, pathname, query }: { items: NavEntry[]; pathname: string; query: string }) {
  return items.map((item) => {
    const isActive = item.end ? pathname === item.to : pathname.startsWith(item.to)
    return (
      <SidebarMenuItem key={item.to}>
        <SidebarMenuButton
          isActive={isActive}
          className="h-9 rounded-lg px-2.5 text-sidebar-foreground/80 hover:text-sidebar-foreground data-active:bg-[#edf7ff] data-active:font-semibold data-active:text-primary data-active:hover:bg-[#edf7ff] data-active:hover:text-primary [&_svg]:text-muted-foreground data-active:[&_svg]:text-primary"
          render={
            <Link
              href={item.sharesPeriod && query ? `${item.to}?${query}` : item.to}
              onMouseEnter={item.prefetch}
              onFocus={item.prefetch}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          }
        />
        {item.badge ? (
          <SidebarMenuBadge
            aria-label={`${item.badge} ${item.badgeLabel ?? ''}`.trim()}
            className="top-2 right-2 rounded-full bg-caution px-1.5 text-white peer-data-active/menu-button:text-white"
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
function NavItemsWithPeriod({ items, pathname }: { items: NavEntry[]; pathname: string }) {
  const searchParams = useSearchParams()
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const query = from && to ? new URLSearchParams({ from, to }).toString() : ''
  return <NavItems items={items} pathname={pathname} query={query} />
}

function NavGroup({ items, pathname }: { items: NavEntry[]; pathname: string }) {
  return (
    <SidebarMenu className="gap-1">
      <Suspense fallback={<NavItems items={items} pathname={pathname} query="" />}>
        <NavItemsWithPeriod items={items} pathname={pathname} />
      </Suspense>
    </SidebarMenu>
  )
}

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
  function prefetchLeads() {
    if (!idToken || !currentProject) return
    const month = reportingToday().slice(0, 7)
    // Skipped while the cached month is still fresh (staleTime).
    queryClient.prefetchQuery({
      queryKey: queryKeys.monthLeads(currentProject.id, month),
      queryFn: () => getMonthLeads(idToken, currentProject.id, month),
    })
  }
  const navItems = mainItems.map((item) => (item.to === '/leads' ? { ...item, badge: awaiting, badgeLabel: 'awaiting review', prefetch: prefetchLeads } : item))
  // Only things someone needs to do are counted, so data notices don't keep it lit.
  const actionCount = useAlerts().data?.actionCount ?? 0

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
          className="inline-flex rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <DucereLogo className="h-8" />
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="px-3 pt-5 pb-3">
          <NavGroup items={navItems} pathname={pathname} />
        </SidebarGroup>
        <SidebarSeparator className="mx-3" />
        <SidebarGroup className="px-3 pt-3 pb-5">
          <SidebarGroupLabel className="px-2.5 text-xs font-medium tracking-widest uppercase">Channels</SidebarGroupLabel>
          <NavGroup items={channelItems} pathname={pathname} />
        </SidebarGroup>
        <SidebarGroup className="mt-auto px-3 pb-3">
          <NavGroup items={[{ ...alertsItem, badge: actionCount, badgeLabel: 'need action' }]} pathname={pathname} />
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
