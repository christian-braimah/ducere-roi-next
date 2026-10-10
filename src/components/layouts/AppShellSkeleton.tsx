import { Skeleton } from '@/components/ui/skeleton'
import { StatPageSkeleton } from '@/components/PageSkeletons'

// The app's frame (floating sidebar, title, a page of cards) drawn while
// Firebase works out who is signed in. Placeholders only: no user, project
// or API data is read or shown, so a signed-out visitor sees nothing but
// this outline before being sent to /login.
export function AppShellSkeleton() {
  return (
    <div className="flex min-h-svh w-full" aria-busy="true">
      <span className="sr-only" role="status">
        Loading
      </span>
      {/* Matches the floating sidebar: 16rem plus its 0.5rem inset each side. */}
      <div className="hidden w-[calc(16rem+1rem)] shrink-0 p-2 md:block" aria-hidden>
        <div className="flex h-[calc(100svh-1rem)] flex-col gap-2 rounded-lg border bg-sidebar px-4 pt-5 pb-3 shadow-sm">
          <Skeleton className="mb-6 h-8 w-28" />
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={`main-${i}`} className="h-8 w-full" />
          ))}
          <Skeleton className="mt-6 mb-1 h-3 w-20" />
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={`channel-${i}`} className="h-8 w-full" />
          ))}
          <Skeleton className="mt-auto h-10 w-full" />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col" aria-hidden>
        <div className="border-b px-4 py-2 md:hidden">
          <Skeleton className="h-6 w-24" />
        </div>
        <div className="pt-8">
          <div className="mx-auto w-full max-w-6xl px-4 md:px-6">
            <Skeleton className="h-8 w-48" />
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
          <StatPageSkeleton />
        </div>
      </div>
    </div>
  )
}
