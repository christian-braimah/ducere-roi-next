'use client'

import { useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'

// RequireAuth's opposite, for the sign-in page: someone already signed in
// goes straight to the Overview. The form isn't drawn until Firebase has
// said who (if anyone) is signed in, so it never flashes up first.
export default function RedirectIfSignedIn({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!loading && user) {
      router.replace('/')
    }
  }, [loading, router, user])

  if (loading || user) {
    return <main className="min-h-svh bg-muted" aria-busy="true" />
  }

  return <>{children}</>
}
