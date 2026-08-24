'use client'

import type { ReactNode } from 'react'
import { AuthProvider } from '@/context/AuthContext'
import { PageHeaderProvider } from '@/context/PageHeaderContext'
import { ProjectProvider } from '@/context/ProjectContext'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ProjectProvider>
        <PageHeaderProvider>{children}</PageHeaderProvider>
      </ProjectProvider>
    </AuthProvider>
  )
}
