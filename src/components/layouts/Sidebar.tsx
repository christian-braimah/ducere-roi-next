'use client'

import { Suspense, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTheme } from 'next-themes'
import { ChevronsUpDown, Globe, LayoutDashboard, LogOut, Mail, Megaphone, Share2, Video } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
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
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'

type NavEntry = {
  label: string
  to: string
  icon: ReactNode
  end?: boolean
  /** Carries the current ?from=&to= date range along (see useUrlDateRange). */
  sharesPeriod?: boolean
}

const navItems: NavEntry[] = [
  { label: 'Overview', to: '/', end: true, icon: <LayoutDashboard /> },
  { label: 'Website', to: '/website', sharesPeriod: true, icon: <Globe /> },
  { label: 'Social', to: '/social', sharesPeriod: true, icon: <Share2 /> },
  { label: 'Email', to: '/email', sharesPeriod: true, icon: <Mail /> },
  { label: 'Webinars', to: '/webinars', sharesPeriod: true, icon: <Video /> },
  { label: 'Advertising', to: '/ads', sharesPeriod: true, icon: <Megaphone /> },
]

// The nav links. Website, Social and Advertising links keep the current
// date range (`query`, e.g. "from=2026-07-01&to=2026-09-30") so moving
// between them keeps the period; Overview has its own month picker.
function NavItems({ pathname, query }: { pathname: string; query: string }) {
  return navItems.map((item) => {
    const isActive = item.end ? pathname === item.to : pathname.startsWith(item.to)
    return (
      <SidebarMenuItem key={item.to}>
        <SidebarMenuButton
          isActive={isActive}
          className="h-9 rounded-lg px-2.5 text-sidebar-foreground/80 hover:text-sidebar-foreground data-active:bg-[#edf7ff] data-active:font-semibold data-active:text-primary data-active:hover:bg-[#edf7ff] data-active:hover:text-primary [&_svg]:text-muted-foreground data-active:[&_svg]:text-primary"
          render={
            <Link href={item.sharesPeriod && query ? `${item.to}?${query}` : item.to}>
              {item.icon}
              <span>{item.label}</span>
            </Link>
          }
        />
      </SidebarMenuItem>
    )
  })
}

// Reads the range from the URL. useSearchParams needs a Suspense boundary
// when pages are prerendered; until it resolves, plain links are shown.
function NavItemsWithPeriod({ pathname }: { pathname: string }) {
  const searchParams = useSearchParams()
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const query = from && to ? new URLSearchParams({ from, to }).toString() : ''
  return <NavItems pathname={pathname} query={query} />
}

export default function Sidebar() {
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  const email = user?.email ?? ''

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
        <SidebarGroup className="px-3 py-5">
          <SidebarMenu className="gap-1">
            <Suspense fallback={<NavItems pathname={pathname} query="" />}>
              <NavItemsWithPeriod pathname={pathname} />
            </Suspense>
          </SidebarMenu>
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
