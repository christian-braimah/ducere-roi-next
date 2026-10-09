'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  CalendarCheck,
  CalendarClock,
  CircleAlert,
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
import { ALERT_GROUPS, type Alert, type AlertGroup, type AlertKind } from '@/lib/alerts'
import { cn } from '@/lib/utils'
import { Alert as Callout, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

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

// One alert: what it is, why, the month it's about, and the one thing to do.
function AlertRow({ alert }: { alert: Alert }) {
  const Icon = ICONS[alert.kind]
  const ready = alert.kind === 'monthReadyToClose'
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          ready ? 'bg-positive/10 text-positive' : alert.group === 'action' ? 'bg-caution/10 text-caution' : 'bg-muted text-muted-foreground',
        )}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {alert.title}
          {alert.period ? (
            <Badge variant="outline" className="font-normal">
              {alert.period}
            </Badge>
          ) : null}
        </p>
        <p className="text-sm text-pretty text-muted-foreground">{alert.detail}</p>
      </div>
      <Button
        variant={alert.group === 'action' ? 'default' : 'outline'}
        size="sm"
        className="self-start sm:self-center"
        nativeButton={false}
        render={<Link href={alert.action.href} />}
      >
        {alert.action.label}
      </Button>
    </li>
  )
}

function AlertsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  )
}

type Filter = 'all' | AlertGroup

// Everything that needs attention, worked out from the data each time it's
// opened: things to do first, then data sources to check. An alert clears
// itself once it's dealt with.
export default function AlertsPage() {
  const { currentProject, loading: projectLoading } = useProject()
  const query = useAlerts()
  const [filter, setFilter] = useState<Filter>('all')
  usePageHeader('Alerts')

  if (projectLoading) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4 md:p-6">
        <Spinner />
      </main>
    )
  }
  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4 md:p-6">
        <p className="text-muted-foreground">Create a project on the Overview page to get started.</p>
      </main>
    )
  }

  const alerts = query.data?.alerts ?? []
  const count = (group: AlertGroup) => alerts.filter((alert) => alert.group === group).length
  const groups = ALERT_GROUPS.filter(({ group }) => filter === 'all' || filter === group)

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          What needs attention across leads, month close and data sources. Each alert clears itself once it&apos;s dealt
          with.
        </p>
        <Button variant="ghost" size="sm" disabled={query.isFetching} onClick={() => query.refetch()}>
          {query.isFetching ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          Check again
        </Button>
      </header>

      <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
        <TabsList variant="line" aria-label="Show">
          <TabsTrigger value="all">All{query.data ? ` · ${alerts.length}` : ''}</TabsTrigger>
          {ALERT_GROUPS.map(({ group, label }) => (
            <TabsTrigger key={group} value={group}>
              {label}
              {query.data ? ` · ${count(group)}` : ''}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {query.error ? (
        <Callout variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to check for alerts</AlertTitle>
          <AlertDescription>{query.error.message}</AlertDescription>
        </Callout>
      ) : query.isPending ? (
        <AlertsSkeleton />
      ) : alerts.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <CircleCheck className="size-8 text-positive" aria-hidden />
            <p className="font-medium">All caught up</p>
            <p className="text-sm text-muted-foreground">Nothing needs attention right now.</p>
          </CardContent>
        </Card>
      ) : (
        groups.map(({ group, label, empty }) => {
          const items = alerts.filter((alert) => alert.group === group)
          return (
            <Card key={group}>
              <CardHeader>
                <CardTitle>{label}</CardTitle>
                <CardDescription>
                  {group === 'action'
                    ? 'Things someone needs to do, most recent month first.'
                    : 'Data sources that are incomplete, out of date or not responding.'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {items.length > 0 ? (
                  <ul className="flex flex-col divide-y rounded-lg border">
                    {items.map((alert) => (
                      <AlertRow key={alert.id} alert={alert} />
                    ))}
                  </ul>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CircleCheck className="size-4 text-positive" aria-hidden /> {empty}
                  </p>
                )}
              </CardContent>
            </Card>
          )
        })
      )}
    </main>
  )
}
