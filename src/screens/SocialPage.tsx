'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import {
  connectHubspot,
  getSocialMetrics,
  type DateRange,
  type SocialMetrics,
} from '../services/metricsService'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Spinner } from '@/components/ui/spinner'
import { Skeleton } from '@/components/ui/skeleton'

type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

// Mirrors the real "loaded" layout below (3 stat cards + two breakdown
// tables + the recent contacts table) so the loading state reserves the
// same shape/space instead of jumping the page around once real data
// arrives — same rationale as `WebsiteMetricsSkeleton` on the Website page.
function SocialMetricsSkeleton() {
  return (
    <>
      <div className="mb-4 flex items-center gap-2">
        <Skeleton className="h-4 w-64" />
      </div>

      <section className="mb-4 grid grid-cols-3 gap-3" aria-label="Loading social summary">
        {Array.from({ length: 3 }).map((_, index) => (
          <Card key={index} className="min-h-[108px] gap-1.5 rounded-[3px] px-3.5 py-3 shadow-none ring-0">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="mt-auto h-3 w-24" />
          </Card>
        ))}
      </section>

      <div className="mb-4 grid grid-cols-2 gap-3">
        {Array.from({ length: 2 }).map((_, cardIndex) => (
          <Card key={cardIndex} className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <Skeleton className="h-[17px] w-32" />
              <Skeleton className="mt-1.5 h-3 w-48" />
            </div>
            <div className="flex flex-col gap-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-4">
                  <Skeleton className="h-4 flex-[3]" />
                  <Skeleton className="h-4 flex-1" />
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
        <div>
          <Skeleton className="h-[17px] w-48" />
          <Skeleton className="mt-1.5 h-3 w-72" />
        </div>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-4">
              <Skeleton className="h-4 flex-[3]" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}

function toDateInputValue(date: Date) {
  return date.toISOString().slice(0, 10)
}

// Inverse of `toDateInputValue`: parses a `yyyy-mm-dd` string as a local
// calendar date (not UTC midnight, which `new Date(string)` would give us
// and which can shift a day off in negative-UTC-offset timezones) for
// handing to the shadcn `DateRangePicker`'s `Date`-based API.
function fromDateInputValue(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

// Sensible default window before the first successful fetch resolves a real
// `range` from the backend: today and 28 days ago, matching the backend's
// own trailing-28-day default when `from`/`to` are omitted.
function defaultDateRange(): DateRange {
  const to = new Date()
  const from = new Date()
  from.setDate(from.getDate() - 28)
  return { from: toDateInputValue(from), to: toDateInputValue(to) }
}

const numberFormatter = new Intl.NumberFormat('en-US')

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

export default function SocialPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [status, setStatus] = useState<PageStatus>('loading')
  const [metrics, setMetrics] = useState<SocialMetrics | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Bound to the date-range filter inputs. Seeded with a sensible default
  // (today / 28 days ago) before the first successful fetch, then kept in
  // sync with the resolved `range` the backend actually used.
  const [dateRange, setDateRange] = useState<DateRange>(() => defaultDateRange())

  const [apiKey, setApiKey] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  const fetchMetrics = useCallback(
    async (range: DateRange) => {
      if (!idToken || !currentProject) return
      setStatus('loading')
      setErrorMessage(null)

      // Get social metrics from metricsService
      try {
        const response = await getSocialMetrics(idToken, currentProject.id, range)
        setMetrics(response.metrics)
        setDateRange({ from: response.metrics.range.from, to: response.metrics.range.to })
        setStatus('loaded')
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load metrics'
        if (message.toLowerCase().includes('not connected')) {
          setStatus('not-connected')
        } else {
          setErrorMessage(message)
          setStatus('error')
        }
      }
    },
    [idToken, currentProject],
  )

  useEffect(() => {
    fetchMetrics(defaultDateRange())
  }, [fetchMetrics])

  function handleApplyRange() {
    fetchMetrics(dateRange)
  }

  // `DateRangePicker` works in terms of `Date`s; `dateRange` itself (and the
  // `getSocialMetrics` call it feeds) stays string-based to match the
  // backend's `from`/`to` query params.
  const dateRangePickerValue: DateRangeValue = useMemo(
    () => ({
      from: fromDateInputValue(dateRange.from, new Date()),
      to: fromDateInputValue(dateRange.to, new Date()),
    }),
    [dateRange.from, dateRange.to],
  )

  function handleRangeChange(next: DateRangeValue) {
    setDateRange({ from: toDateInputValue(next.from), to: toDateInputValue(next.to) })
  }

  // Connect HubSpot
  async function handleConnect(event: FormEvent) {
    event.preventDefault()
    if (!idToken || !apiKey.trim()) return
    setConnecting(true)
    setConnectError(null)
    try {
      await connectHubspot(idToken, apiKey.trim())
      await fetchMetrics(dateRange)
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Unable to connect HubSpot')
    } finally {
      setConnecting(false)
    }
  }

  // Create a project in the database
  async function handleCreateProject(event: FormEvent) {
    event.preventDefault()
    if (!newProjectName.trim()) return
    setCreatingProject(true)
    try {
      await createProject(newProjectName.trim())
      setNewProjectName('')
    } finally {
      setCreatingProject(false)
    }
  }

  // The date-range control only makes sense once there's a project and the
  // page isn't showing the "connect HubSpot" empty state — mirrors the
  // Website page's convention of putting the filter into the shared TopBar
  // via `usePageHeader`'s `actions` slot.
  const showDateRangeControls = Boolean(currentProject) && status !== 'not-connected'
  usePageHeader(
    'Social',
    showDateRangeControls ? (
      <>
        <DateRangePicker range={dateRangePickerValue} onRangeChange={handleRangeChange} />
        <Button
          type="button"
          onClick={handleApplyRange}
          disabled={status === 'loading'}
          className="h-9.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
        >
          Apply
        </Button>
      </>
    ) : undefined,
  )

  if (projectLoading) {
    return (
      <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
        <Spinner />
      </main>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
        <header className="mb-5">
          <h1 className="text-2xl font-semibold text-foreground">Social</h1>
        </header>
        <Card className="gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">
              Create a project to get started
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Social analytics are tracked per project. Create your first project below.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={handleCreateProject}>
            <div className="flex min-w-55 flex-1 flex-col gap-1.5">
              <Label htmlFor="project-name" className="text-[10px] tracking-wide text-muted-foreground uppercase">
                Project name
              </Label>
              <Input
                id="project-name"
                type="text"
                required
                value={newProjectName}
                onChange={(event) => setNewProjectName(event.target.value)}
                className="h-9.5 rounded-[3px]"
              />
            </div>
            <Button
              type="submit"
              disabled={creatingProject}
              className="h-9.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {creatingProject ? 'Creating...' : 'Create project'}
            </Button>
          </form>
        </Card>
      </main>
    )
  }

  const topNetwork = metrics && metrics.summary.byNetwork.length > 0 ? metrics.summary.byNetwork[0] : null
  const topLifecycleStage =
    metrics && metrics.summary.byLifecycleStage.length > 0 ? metrics.summary.byLifecycleStage[0] : null

  return (
    <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-foreground">Social</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          HubSpot contacts and leads whose original traffic source was social media, for the
          selected date range.
        </p>
      </header>

      {status === 'loading' ? <SocialMetricsSkeleton /> : null}

      {status === 'error' ? (
        <Card className="rounded-[3px] px-5 py-4 shadow-none ring-0">
          <p className="text-xs text-destructive">{errorMessage}</p>
        </Card>
      ) : null}

      {status === 'not-connected' ? (
        <Card className="gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">Connect HubSpot</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Enter your HubSpot private app access token to start pulling social contact
              metrics.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={handleConnect}>
            <div className="flex min-w-55 flex-1 flex-col gap-1.5">
              <Label htmlFor="api-key" className="text-[10px] tracking-wide text-muted-foreground uppercase">
                HubSpot API key
              </Label>
              <Input
                id="api-key"
                type="text"
                placeholder="e.g. pat-na1-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                required
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                className="h-9.5 rounded-[3px]"
              />
            </div>
            <Button
              type="submit"
              disabled={connecting}
              className="h-9.5 rounded-[3px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {connecting ? 'Connecting...' : 'Connect'}
            </Button>
          </form>
          {connectError ? <p className="text-xs text-destructive">{connectError}</p> : null}
        </Card>
      ) : null}

      {status === 'loaded' && metrics ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Data note:</span>
            <span>
              HubSpot social-sourced contacts for {metrics.range.from} to {metrics.range.to}.
            </span>
          </div>

          {metrics.truncated ? (
            <p className="mb-4 text-xs text-muted-foreground">
              Showing the most recent 100 of {formatNumber(metrics.summary.totalSocialContacts)}{' '}
              social contacts; network/lifecycle breakdowns reflect this sample.
            </p>
          ) : null}

          <section className="mb-4 grid grid-cols-3 gap-3" aria-label="Social summary">
            <StatCard
              label="Total Social Contacts"
              value={formatNumber(metrics.summary.totalSocialContacts)}
              tone="positive"
            />
            <StatCard
              label="Top Network"
              value={topNetwork ? topNetwork.network : '—'}
              helper={topNetwork ? `${formatNumber(topNetwork.count)} contacts` : undefined}
              tone="neutral"
            />
            <StatCard
              label="Top Lifecycle Stage"
              value={topLifecycleStage ? topLifecycleStage.stage : '—'}
              helper={
                topLifecycleStage ? `${formatNumber(topLifecycleStage.count)} contacts` : undefined
              }
              tone="neutral"
            />
          </section>

          <div className="mb-4 grid grid-cols-2 gap-3">
            <Card className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
              <div>
                <h2 className="text-[17px] font-semibold text-foreground">By network</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Social contacts grouped by originating network.
                </p>
              </div>
              {metrics.summary.byNetwork.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                        Network
                      </TableHead>
                      <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                        Contacts
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metrics.summary.byNetwork.map((entry) => (
                      <TableRow key={entry.network} className="hover:bg-transparent">
                        <TableCell className="font-medium text-foreground">{entry.network}</TableCell>
                        <TableCell>{formatNumber(entry.count)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No social-sourced contacts in this date range.
                </p>
              )}
            </Card>

            <Card className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
              <div>
                <h2 className="text-[17px] font-semibold text-foreground">By lifecycle stage</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Social contacts grouped by HubSpot lifecycle stage.
                </p>
              </div>
              {metrics.summary.byLifecycleStage.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                        Stage
                      </TableHead>
                      <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                        Contacts
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metrics.summary.byLifecycleStage.map((entry) => (
                      <TableRow key={entry.stage} className="hover:bg-transparent">
                        <TableCell className="font-medium text-foreground">{entry.stage}</TableCell>
                        <TableCell>{formatNumber(entry.count)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No social-sourced contacts in this date range.
                </p>
              )}
            </Card>
          </div>

          <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Recent social contacts</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Name, email, network, and lifecycle stage for the current period.
              </p>
            </div>
            {metrics.contacts.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      Name
                    </TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      Email
                    </TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      Network
                    </TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      Created
                    </TableHead>
                    <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      Lifecycle Stage
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.contacts.map((contact) => (
                    <TableRow key={contact.id} className="hover:bg-transparent">
                      <TableCell className="font-medium text-foreground">{contact.name}</TableCell>
                      <TableCell>{contact.email}</TableCell>
                      <TableCell>{contact.network}</TableCell>
                      <TableCell>{new Date(contact.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell>{contact.lifecycleStage}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-xs text-muted-foreground">
                No social-sourced contacts in this date range.
              </p>
            )}
          </Card>
        </>
      ) : null}
    </main>
  )
}
