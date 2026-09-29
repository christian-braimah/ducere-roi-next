'use client'

import type { ReactNode } from 'react'
import { ThemeProvider } from 'next-themes'
import { AuthProvider } from '@/context/AuthContext'
import { PageHeaderProvider } from '@/context/PageHeaderContext'
import { ProjectProvider } from '@/context/ProjectContext'
import { Toaster } from '@/components/ui/sonner'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <AuthProvider>
        <ProjectProvider>
          <PageHeaderProvider>{children}</PageHeaderProvider>
        </ProjectProvider>
      </AuthProvider>
      <Toaster />
    </ThemeProvider>
  )
}
