import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

// A page's outline while the project (or the signed-in user) is still being
// read: the same frame as the loaded page, so content lands where the
// placeholders were rather than replacing a spinner.
export function PageLoading({ children }: { children?: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6" aria-busy="true">
      <span className="sr-only" role="status">
        Loading
      </span>
      {children ?? <StatPageSkeleton />}
    </main>
  )
}

// A row of stat cards, as on the Social, Email and Webinars pages.
export function StatCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index} size="sm">
          <CardHeader>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-8 w-16" />
          </CardHeader>
        </Card>
      ))}
    </div>
  )
}

// Stat cards above a chart card: the common page layout.
export function StatPageSkeleton() {
  return (
    <>
      <StatCardsSkeleton />
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    </>
  )
}
