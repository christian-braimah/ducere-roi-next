'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import GrowthChart, { type TrendSeries } from '../components/GrowthChart'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import {
  connectGoogleAnalytics,
  getSyncStatus,
  getWebsiteMetrics,
  type DateRange,
  type SyncStatus,
  type WebsiteMetrics,
} from '../services/metricsService'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Spinner } from "@/components/ui/spinner"
import { Skeleton } from '@/components/ui/skeleton'


type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

// Mirrors the real "loaded" layout below (6 stat cards + the top-pages
// table) so the loading state reserves the same shape/space instead of
// jumping the page around once real data arrives — a skeleton communicates
// "content is coming, here's roughly what/where" better than a bare spinner
// for a content-shaped wait like this one.
function WebsiteMetricsSkeleton() {
  return (
    <>
      <div className="mb-4 flex items-center gap-2">
        <Skeleton className="h-4 w-64" />
      </div>

      <section className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Loading website summary">
        {Array.from({ length: 6 }).map((_, index) => (
          <Card key={index} className="min-h-[108px] gap-1.5 rounded-[3px] px-3.5 py-3 shadow-none ring-0">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="mt-auto h-3 w-24" />
          </Card>
        ))}
      </section>

      <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
        <div>
          <Skeleton className="h-[17px] w-40" />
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

// Fixed categorical order, validated as a colorblind-safe pair via the
// dataviz skill's script before use here — never reorder or add a slot
// without re-validating (this app's --chart-3/--chart-2 pair fails CVD
// separation, so a 3rd series here would need --chart-4, not --chart-3).
const GROWTH_SERIES: TrendSeries[] = [
  { key: 'activeUsers', label: 'Active users', color: 'var(--chart-1)' },
  { key: 'newUsers', label: 'New users', color: 'var(--chart-2)' },
]

// Traffic-by-channel is capped at 2 named channels + "Other" (3 series
// total) for the same reason — this app's chart token set only has one
// fully colorblind-safe 3-color combination (chart-1/chart-2/chart-4).
const CHANNEL_SERIES_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-4)']
const CONTACT_FORM_SERIES: TrendSeries[] = [
  { key: 'submissions', label: 'Submissions', color: 'var(--chart-1)' },
]

const numberFormatter = new Intl.NumberFormat('en-US')

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

function formatBounceRate(bounceRate: number) {
  return `${(bounceRate * 100).toFixed(1)}%`
}

function PageTitleLink({ title, url }: { title: string; url: string | null }) {
  if (!url) {
    return <span>{title}</span>
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="text-primary underline-offset-4 hover:underline"
    >
      {title}
    </a>
  )
}

// Renders the real GA4 sync freshness (GET /api/integrations/:provider/sync-status)
// using the Status Chip component style. Shown instead of the Figma design's
// non-functional "Q2 2026" / "vs baseline" / "Last meaningful touch" controls,
// which this app does not implement.
function SyncStatusIndicator({ status }: { status: SyncStatus | null }) {
  if (!status || !status.connected) return null

  if (!status.lastSyncedAt) {
    return <Badge variant="secondary">Not synced yet</Badge>
  }

  const syncedAt = new Date(status.lastSyncedAt)
  const hoursAgo = (Date.now() - syncedAt.getTime()) / (1000 * 60 * 60)
  const isFresh = hoursAgo <= 24

  return (
    <Badge
      variant={isFresh ? 'default' : 'outline'}
      title={`GA4 data last synced ${syncedAt.toLocaleString()}`}
    >
      {isFresh ? 'Fresh' : 'Stale'} &middot; synced {syncedAt.toLocaleDateString()}
    </Badge>
  )
}

export default function WebsitePage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [status, setStatus] = useState<PageStatus>('loading')
  const [metrics, setMetrics] = useState<WebsiteMetrics | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)

  // Bound to the date-range filter inputs. Seeded with a sensible default
  // (today / 28 days ago) before the first successful fetch, then kept in
  // sync with the resolved `range` the backend actually used.
  const [dateRange, setDateRange] = useState<DateRange>(() => defaultDateRange())

  const [propertyId, setPropertyId] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  const fetchMetrics = useCallback(
    async (range: DateRange) => {
      if (!idToken || !currentProject) return
      setStatus('loading')
      setErrorMessage(null)

      // Get web metrics from metricsService
      try {
        const response = await getWebsiteMetrics(idToken, currentProject.id, range)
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
  // `getWebsiteMetrics` call it feeds) stays string-based to match the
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

  useEffect(() => {
    if (!idToken) return
    getSyncStatus(idToken, 'google-analytics')
      .then(setSyncStatus)
      .catch(() => setSyncStatus(null))
  }, [idToken, status])

  // Connect Google Analytics
  async function handleConnect(event: FormEvent) {
    event.preventDefault()
    if (!idToken || !propertyId.trim()) return
    setConnecting(true)
    setConnectError(null)
    try {
      await connectGoogleAnalytics(idToken, propertyId.trim())
      await fetchMetrics(dateRange)
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Unable to connect Google Analytics')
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
  // page isn't showing the "connect Google Analytics" empty state — mirrors
  // the visibility the inline filter used to have, just relocated into the
  // shared TopBar via `usePageHeader`'s `actions` slot.
  const showDateRangeControls = Boolean(currentProject) && status !== 'not-connected'
  usePageHeader(
    'Website',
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
       <Spinner/>
      </main>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
        <Card className="gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">
              Create a project to get started
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Website analytics are tracked per project. Create your first project below.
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

  return (
    <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
      <header className="mb-5">
        <p className="mt-0.5 text-xs text-muted-foreground">
          Active users, engagement, and top pages from Google Analytics for the selected date
          range.
        </p>
      </header>

      {status === 'loading' ? <WebsiteMetricsSkeleton /> : null}

      {status === 'error' ? (
        <Card className="rounded-[3px] px-5 py-4 shadow-none ring-0">
          <p className="text-xs text-destructive">{errorMessage}</p>
        </Card>
      ) : null}

      {status === 'not-connected' ? (
        <Card className="gap-4 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">Connect Google Analytics</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Enter your GA4 property ID to start pulling website metrics.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={handleConnect}>
            <div className="flex min-w-55 flex-1 flex-col gap-1.5">
              <Label htmlFor="property-id" className="text-[10px] tracking-wide text-muted-foreground uppercase">
                GA4 property ID
              </Label>
              <Input
                id="property-id"
                type="text"
                placeholder="e.g. 123456789"
                required
                value={propertyId}
                onChange={(event) => setPropertyId(event.target.value)}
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
              Google Analytics activity for {metrics.range.from} to {metrics.range.to}.
            </span>
            <SyncStatusIndicator status={syncStatus} />
          </div>

          <section className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-label="Website summary">
            <StatCard
              label="Active Users"
              value={formatNumber(metrics.summary.activeUsers)}
              tone="positive"
            />
            <StatCard
              label="New Users"
              value={formatNumber(metrics.summary.newUsers)}
              tone="positive"
            />
            <StatCard
              label="Top Page Views"
              value={metrics.summary.topPage ? formatNumber(metrics.summary.topPage.views) : '—'}
              helper={metrics.summary.topPage?.pageTitle || 'No page data in range'}
              tone="neutral"
              suppressed={!metrics.summary.topPage}
            />
            <StatCard
              label="Contact Form Submissions"
              value={formatNumber(metrics.contactForm.totalSubmissions)}
              helper={
                metrics.contactForm.unavailableReason
                  ? metrics.contactForm.unavailableReason
                  : `${formatNumber(metrics.contactForm.uniqueContacts)} unique email${metrics.contactForm.uniqueContacts === 1 ? '' : 's'}`
              }
              tone={metrics.contactForm.unavailableReason ? 'neutral' : 'positive'}
              suppressed={Boolean(metrics.contactForm.unavailableReason)}
            />
          </section>

          <section className="mb-4 grid grid-cols-1 gap-3 2xl:grid-cols-3" aria-label="Website performance charts">
            {/* Month-over-month growth */}
            <Card className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
              <div>
                <h2 className="text-[17px] font-semibold text-foreground">Growth, month over month</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Active and new users for each of the last {metrics.growth.length} months.
                </p>
              </div>
              <GrowthChart data={metrics.growth} series={GROWTH_SERIES} ariaLabel="Monthly active and new users trend" />
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">View as table</summary>
                <div className="mt-2 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Month</TableHead>
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Active users</TableHead>
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">New users</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.growth.map((point) => (
                        <TableRow key={point.month} className="hover:bg-transparent">
                          <TableCell className="font-medium text-foreground">{point.month}</TableCell>
                          <TableCell>{formatNumber(point.activeUsers)}</TableCell>
                          <TableCell>{formatNumber(point.newUsers)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </details>
            </Card>

            {/* Traffic by channel over time */}
            <Card className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
              <div>
                <h2 className="text-[17px] font-semibold text-foreground">Traffic by channel</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Where sessions came from, by month — the top {metrics.channelGrowth.channels.length > 1 ? metrics.channelGrowth.channels.length - 1 : metrics.channelGrowth.channels.length} channel
                  {metrics.channelGrowth.channels.length > 2 ? 's' : ''}
                  {metrics.channelGrowth.channels.includes('Other') ? ', everything else grouped as Other' : ''}.
                </p>
              </div>
              <GrowthChart
                data={metrics.channelGrowth.points}
                series={metrics.channelGrowth.channels.map((channel, index) => ({
                  key: channel,
                  label: channel,
                  color: CHANNEL_SERIES_COLORS[index],
                }))}
                ariaLabel="Monthly sessions by traffic channel"
              />
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">View as table</summary>
                <div className="mt-2 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">Month</TableHead>
                        {metrics.channelGrowth.channels.map((channel) => (
                          <TableHead key={channel} className="text-[10px] tracking-wide text-muted-foreground uppercase">
                            {channel}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.channelGrowth.points.map((point) => (
                        <TableRow key={point.month} className="hover:bg-transparent">
                          <TableCell className="font-medium text-foreground">{point.month}</TableCell>
                          {metrics.channelGrowth.channels.map((channel) => (
                            <TableCell key={channel}>{formatNumber(Number(point[channel]) || 0)}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </details>
            </Card>

            <Card className="gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
              <div>
                <h2 className="text-[17px] font-semibold text-foreground">Contact form submissions</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  HubSpot submissions for {metrics.contactForm.form?.name || 'the configured website contact form'}.
                </p>
              </div>
              {metrics.contactForm.unavailableReason ? (
                <p className="text-xs text-muted-foreground">{metrics.contactForm.unavailableReason}</p>
              ) : (
                <>
                  <GrowthChart
                    data={metrics.contactForm.byMonth}
                    series={CONTACT_FORM_SERIES}
                    ariaLabel="Monthly website contact form submissions"
                    type="bar"
                  />
                  {metrics.contactForm.recentSubmissions.length > 0 ? (
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer select-none">Recent submissions</summary>
                      <div className="mt-2 overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                                Submitted
                              </TableHead>
                              <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                                Email
                              </TableHead>
                              <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                                Page
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {metrics.contactForm.recentSubmissions.map((submission) => (
                              <TableRow key={submission.id} className="hover:bg-transparent">
                                <TableCell>{new Date(submission.submittedAt).toLocaleDateString()}</TableCell>
                                <TableCell>{submission.email || '—'}</TableCell>
                                <TableCell>
                                  {submission.pageUrl ? (
                                    <a
                                      href={submission.pageUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-primary underline-offset-4 hover:underline"
                                    >
                                      {submission.pageUrl}
                                    </a>
                                  ) : (
                                    '—'
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </details>
                  ) : null}
                </>
              )}
            </Card>
          </section>

          {/* Top Pages Table */}
          <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
            <div>
              <h2 className="text-[17px] font-semibold text-foreground">Top pages &amp; screens</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Views, active users, events, and bounce rate for the current period.
              </p>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                    Page Title
                  </TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                    Views
                  </TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                    Active
                  </TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                    Events
                  </TableHead>
                  <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                    Bounce
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {metrics.topPages.map((page) => (
                  <TableRow key={`${page.pageTitle}-${page.url || 'no-url'}`} className="hover:bg-transparent">
                    <TableCell className="font-medium text-foreground">
                      <PageTitleLink title={page.pageTitle} url={page.url} />
                    </TableCell>
                    <TableCell>{formatNumber(page.views)}</TableCell>
                    <TableCell>{formatNumber(page.activeUsers)}</TableCell>
                    <TableCell>{formatNumber(page.events)}</TableCell>
                    <TableCell>{formatBounceRate(page.bounceRate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {metrics.notFoundWarning ? (
            <Card className="mb-4 gap-1.5 rounded-[3px] border border-caution/30 bg-surface-caution px-5 py-4 shadow-none ring-0">
              <div className="flex items-center gap-2">
                <Badge variant="outline">404 Warning</Badge>
                <h2 className="text-[15px] font-semibold text-foreground">
                  {metrics.notFoundWarning.pageTitle}
                </h2>
              </div>
              <p className="text-xs text-muted-foreground">
                {formatNumber(metrics.notFoundWarning.views)} views &middot;{' '}
                {formatBounceRate(metrics.notFoundWarning.bounceRate)} bounce rate
              </p>
            </Card>
          ) : null}

          {metrics.pagesToActOn.largestEntryPoint ? (
            <section
              className={cn(
                'grid gap-3',
                metrics.pagesToActOn.fixFirst ? 'md:grid-cols-2' : 'grid-cols-1',
              )}
              aria-label="Pages to act on"
            >
              <Card className="gap-1.5 rounded-[3px] px-5 py-4 shadow-none ring-0">
                <p className="text-[10px] tracking-wide text-muted-foreground uppercase">
                  Largest Entry Point
                </p>
                <p className="text-[17px] font-semibold text-foreground">
                  <PageTitleLink
                    title={metrics.pagesToActOn.largestEntryPoint.pageTitle}
                    url={metrics.pagesToActOn.largestEntryPoint.url}
                  />
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatNumber(metrics.pagesToActOn.largestEntryPoint.views)} views
                </p>
              </Card>

              {metrics.pagesToActOn.fixFirst ? (
                <Card className="gap-1.5 rounded-[3px] px-5 py-4 shadow-none ring-0">
                  <p className="text-[10px] tracking-wide text-muted-foreground uppercase">
                    Fix First
                  </p>
                  <p className="text-[17px] font-semibold text-foreground">
                    <PageTitleLink
                      title={metrics.pagesToActOn.fixFirst.pageTitle}
                      url={metrics.pagesToActOn.fixFirst.url}
                    />
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(metrics.pagesToActOn.fixFirst.views)} views &middot;{' '}
                    {formatBounceRate(metrics.pagesToActOn.fixFirst.bounceRate)} bounce rate
                  </p>
                </Card>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  )
}
