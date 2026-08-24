import type { ReactNode } from 'react'
import RequireAuth from '@/components/RequireAuth'
import AppShell from '@/components/layouts/AppShell'

export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <AppShell>{children}</AppShell>
    </RequireAuth>
  )
}
