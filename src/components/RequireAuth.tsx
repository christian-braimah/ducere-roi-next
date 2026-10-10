'use client'

import { useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import { AppShellSkeleton } from './layouts/AppShellSkeleton'

export default function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login')
    }
  }, [loading, router, user])

  // The app's outline, not a blank page with a spinner, until the user is
  // known; it holds no data. Signed out, it stays while the redirect happens,
  // and the protected pages (and their requests) never mount.
  if (loading || !user) {
    return <AppShellSkeleton />
  }

  return <>{children}</>
}
