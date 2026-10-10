'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bell } from 'lucide-react'
import Sidebar from './Sidebar'
import TopBar, { routeTitle } from './TopBar'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { usePageHeaderState } from '@/context/PageHeaderContext'
import { useAlerts } from '@/hooks/useApiQueries'
import { cn } from '@/lib/utils'

// The phone top bar: the menu, where you are, and the alerts that need
// action, so none of them needs the drawer opened.
function MobileTopBar() {
  const { title: publishedTitle } = usePageHeaderState()
  const pathname = usePathname() ?? '/'
  const title = publishedTitle || routeTitle(pathname)
  const actionCount = useAlerts().data?.actionCount ?? 0
  const onAlerts = pathname.startsWith('/alerts')
  return (
    <div className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
      <SidebarTrigger className="size-[44px] text-muted-foreground" aria-label="Open menu" />
      <span className="min-w-0 flex-1 truncate text-base font-semibold" aria-hidden>
        {title}
      </span>
      <Link
        href="/alerts"
        aria-label={actionCount > 0 ? `Alerts: ${actionCount} need action` : 'Alerts'}
        aria-current={onAlerts ? 'page' : undefined}
        className={cn(
          'relative inline-flex size-[44px] items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
          onAlerts && 'text-primary',
        )}
      >
        <Bell className="size-5" aria-hidden />
        {actionCount > 0 ? (
          <span className="absolute top-1.5 right-1.5 min-w-4 rounded-full bg-caution px-1 text-center text-[10px] leading-4 font-semibold text-caution-foreground">
            {actionCount > 99 ? '99+' : actionCount}
          </span>
        ) : null}
      </Link>
    </div>
  )
}

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <Sidebar />
      <SidebarInset>
        <MobileTopBar />
        <TopBar />
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
}
