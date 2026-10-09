'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  CalendarCheck,
  CalendarClock,
  CircleAlert,
  ChevronRight,
  CircleCheck,
  DollarSign,
  Megaphone,
  PlugZap,
  RefreshCw,
  Share2,
  UserRoundCheck,
  type LucideIcon,
} from 'lucide-react'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import { useAlerts } from '@/hooks/useApiQueries'
import { ALERT_GROUPS, type Alert, type AlertKind } from '@/lib/alerts'
import { cn } from '@/lib/utils'
import { Alert as Callout, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'

const ICONS: Record<AlertKind, LucideIcon> = {
  leadsAwaitingReview: UserRoundCheck,
  leadsToUpdate: RefreshCw,
  monthReadyToClose: CalendarCheck,
  monthOverdue: CalendarClock,
  costsMissing: DollarSign,
  googleAdsIncomplete: Megaphone,
  linkedinOutOfDate: Share2,
  connectionFailing: PlugZap,
}

// The icon tile's colour says what an alert is about: leads, closing a
// month (green once it's ready), or a data source.
function tileClass(alert: Alert): string {
  if (alert.kind === 'monthReadyToClose') return 'bg-positive/10 text-positive'
  if (alert.kind === 'leadsAwaitingReview' || alert.kind === 'leadsToUpdate') return 'bg-primary/10 text-primary'
  if (alert.group === 'action') return 'bg-caution/10 text-caution'
  return 'bg-muted text-muted-foreground'
}

// One alert as a card (after Remote's "Things to do"): an icon tile, what it
// is and why, and the month it's about. The whole card goes to where it's
// dealt with.
function AlertCard({ alert }: { alert: Alert }) {
  const Icon = ICONS[alert.kind]
  return (
    <li>
      <Link
        href={alert.action.href}
        className="group flex items-center gap-4 rounded-xl border bg-card px-4 py-4 shadow-xs transition-colors hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', tileClass(alert))} aria-hidden>
          <Icon className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium">{alert.title}</span>
          <span className="text-sm text-pretty text-muted-foreground">{alert.detail}</span>
        </span>
        <span className="hidden shrink-0 text-sm text-muted-foreground sm:block">{alert.period}</span>
        <span className="sr-only">{alert.action.label}</span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </Link>
    </li>
  )
}

function AlertsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-6 w-40" />
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-xl" />
      ))}
    </div>
  )
}

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

// "just now", "2 minutes ago".
function checkedAgo(at: number, now: number): string {
  const minutes = Math.round((now - at) / 60_000)
  return minutes < 1 ? 'just now' : ago.format(-minutes, 'minute')
}

// Everything that needs attention, worked out from the data each time it's
// opened: things to do first, then data sources to check. An alert clears
// itself once it's dealt with.
export default function AlertsPage() {
  const { currentProject, loading: projectLoading } = useProject()
  const query = useAlerts()
  usePageHeader('Alerts')
  // Re-render each minute so "checked … ago" stays true.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  if (projectLoading) {
    return (
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <Spinner />
      </main>
    )
  }
  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <p className="text-muted-foreground">Create a project on the Overview page to get started.</p>
      </main>
    )
  }

  const alerts = query.data?.alerts ?? []

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">Here&apos;s what needs attention</h2>
          <p className="text-sm text-muted-foreground">
            Across leads, month close and data sources. Each alert clears itself once it&apos;s dealt with.
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled={query.isFetching} onClick={() => query.refetch()}>
          {query.isFetching ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          {query.isFetching ? 'Checking…' : query.dataUpdatedAt ? `Checked ${checkedAgo(query.dataUpdatedAt, now)}` : 'Check again'}
        </Button>
      </header>

      {query.error ? (
        <Callout variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to check for alerts</AlertTitle>
          <AlertDescription>{query.error.message}</AlertDescription>
        </Callout>
      ) : query.isPending ? (
        <AlertsSkeleton />
      ) : alerts.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-positive/10 text-positive" aria-hidden>
            <CircleCheck className="size-6" />
          </span>
          <p className="font-medium">All caught up</p>
          <p className="text-sm text-muted-foreground">Nothing needs attention right now.</p>
        </div>
      ) : (
        <>
          {ALERT_GROUPS.map(({ group, label, empty }) => {
            const items = alerts.filter((alert) => alert.group === group)
            return (
              <section key={group} className="flex flex-col gap-3" aria-label={label}>
                <h3 className="font-semibold">
                  {label} <span className="font-normal text-muted-foreground">({items.length})</span>
                </h3>
                {items.length > 0 ? (
                  <ul className="flex flex-col gap-2.5">
                    {items.map((alert) => (
                      <AlertCard key={alert.id} alert={alert} />
                    ))}
                  </ul>
                ) : (
                  <p className="flex items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
                    <CircleCheck className="size-4 text-positive" aria-hidden /> {empty}
                  </p>
                )}
              </section>
            )
          })}
          <p className="text-center text-xs text-muted-foreground">
            Showing all {alerts.length} {alerts.length === 1 ? 'alert' : 'alerts'}
          </p>
        </>
      )}
    </main>
  )
}
