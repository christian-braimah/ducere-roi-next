'use client'

import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'
import { AuthProvider } from '@/context/AuthContext'
import { PageHeaderProvider } from '@/context/PageHeaderContext'
import { ProjectProvider } from '@/context/ProjectContext'
import { Toaster } from '@/components/ui/sonner'

// API data is cached in the browser (see hooks/useApiQueries.ts): a page
// visited again shows its data at once and refreshes it in the background
// once it's a minute old, or when the window regains focus.
function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 60_000, gcTime: 10 * 60_000, refetchOnWindowFocus: true, retry: 1 },
    },
  })
}

export function Providers({ children }: { children: ReactNode }) {
  // One client per browser session (not per render).
  const [queryClient] = useState(makeQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <AuthProvider>
          <ProjectProvider>
            <PageHeaderProvider>{children}</PageHeaderProvider>
          </ProjectProvider>
        </AuthProvider>
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  )
}
