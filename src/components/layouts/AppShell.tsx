'use client'

import type { ReactNode } from 'react'
import { DucereLogo } from '@/components/brand/DucereLogo'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <Sidebar />
      <SidebarInset>
        <div className="flex items-center gap-2 border-b bg-background px-4 py-2 md:hidden">
          <SidebarTrigger className="text-muted-foreground" />
          <DucereLogo className="h-6" />
        </div>
        <TopBar />
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
}
