'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { LayoutDashboard, LogOut, Megaphone, Share2, UserPlus, Globe } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import {
  Sidebar as SidebarPrimitive,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '@/components/ui/sidebar'

type NavEntry = {
  label: string
  to: string
  icon: ReactNode
  end?: boolean
}

const navItems: NavEntry[] = [
  { label: 'Overview', to: '/', end: true, icon: <LayoutDashboard /> },
  { label: 'Website', to: '/website', icon: <Globe /> },
  { label: 'Social', to: '/social', icon: <Share2 /> },
  { label: 'Advertising', to: '/ads', icon: <Megaphone /> },
]

const disabledNavItems: { label: string; icon: ReactNode }[] = [{ label: 'Leads', icon: <UserPlus /> }]

export default function Sidebar() {
  const { signOut } = useAuth()
  const pathname = usePathname() ?? '/'
  const router = useRouter()

  async function handleLogout() {
    await signOut()
    router.push('/login')
  }

  return (
    <SidebarPrimitive collapsible="offcanvas">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <span className="flex size-5.5 shrink-0 items-center justify-center rounded-[3px] bg-sidebar-foreground text-[11px] font-semibold text-sidebar">
            D
          </span>
          <span className="text-[13.5px] text-sidebar-foreground">Ducere · Marketing Performance</span>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="text-sidebar-foreground">NAVIGATION</SidebarGroupLabel>
          <SidebarMenu>
            {navItems.map((item) => {
              const isActive = item.end ? pathname === item.to : pathname.startsWith(item.to)
              return (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    isActive={isActive}
                    render={
                      <Link href={item.to}>
                        {item.icon}
                        <span>{item.label}</span>
                      </Link>
                    }
                  />
                </SidebarMenuItem>
              )
            })}
            {disabledNavItems.map((item) => (
              <SidebarMenuItem key={item.label}>
                <SidebarMenuButton disabled tooltip="Coming soon">
                  {item.icon}
                  <span>{item.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        <SidebarSeparator className="my-2" />

        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton onClick={handleLogout}>
                <LogOut />
                <span>Log out</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <div className="flex items-center gap-2 border-t border-sidebar-border px-2 pt-3 pb-1">
          <span className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-sidebar-foreground text-[10px] font-bold text-sidebar">
            G
          </span>
          <span className="text-xs text-muted-foreground">Delivered by Grayjoy Digital</span>
        </div>
      </SidebarFooter>
    </SidebarPrimitive>
  )
}
