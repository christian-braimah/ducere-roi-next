'use client'

import { formatDate, formatDateTime, formatMonth } from '@/lib/formatDate'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import GrowthChart, { type TrendSeries } from '../components/GrowthChart'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PagePreviewLink } from '@/components/PagePreviewLink'
import {
  connectGoogleAnalytics,
  getSyncStatus,
  getWebsiteMetrics,
  type DateRange,
  type SyncStatus,
  type WebsiteMetrics,
} from '../services/metricsService'
import { ChevronDown, CircleAlert, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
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
import { compareMetric } from '@/lib/compare'
import { comparablePreviousRange, reportingMonthRange } from '@/lib/monthRange'


type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

// Mirrors the real "loaded" layout below (4 stat cards + the top-pages
// table) so the loading state reserves the same shape/space instead of
// jumping the page around once real data arrives — a skeleton communicates
// "content is coming, here's roughly what/where" better than a bare spinner
// for a content-shaped wait like this one.
function WebsiteMetricsSkeleton() {
  return (
    <>
      <Skeleton className="h-4 w-64" />

      <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Loading website summary">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index} size="sm">
            <CardHeader>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-16" />
            </CardHeader>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-4">
              <Skeleton className="h-4 flex-[3]" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  )
}

// "View as table" disclosure under each chart: a ghost Button trigger whose
// chevron flips when the panel is open (Base UI sets `data-panel-open` on
// the trigger).
function TableCollapsible({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger
        className="group"
        render={<Button variant="ghost" size="sm" />}
      >
        {label}
        <ChevronDown className="transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 overflow-x-auto">{children}</CollapsibleContent>
    </Collapsible>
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

function isOverviewMonth(from: string, to: string) {
  const current = reportingMonthRange()
  return from === current.from && to === current.to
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

// Pages on the firm's own site get a hover card with their SEO preview;
// the server only fetches previews for that site (see linkPreview.ts).
const PREVIEWABLE_URL = /^https?:\/\/([a-z0-9-]+\.)*ducerewealth\.com(\/|$)/i

function PageTitleLink({ title, url }: { title: string; url: string | null }) {
  if (!url) {
    return <span>{title}</span>
  }

  if (PREVIEWABLE_URL.test(url)) {
    return <PagePreviewLink title={title} url={url} />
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
      title={`GA4 data last synced ${formatDateTime(syncedAt)}`}
    >
      {isFresh ? 'Fresh' : 'Stale'} &middot; synced {formatDate(syncedAt)}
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

  // Seeded with the current calendar month, the same window Overview uses,
  // then kept in sync with the range the backend actually used.
  const [dateRange, setDateRange] = useState<DateRange>(() => reportingMonthRange())
  const [previousMetrics, setPreviousMetrics] = useState<WebsiteMetrics | null>(null)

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
      setPreviousMetrics(null)

      const requested = { from: range.from ?? '', to: range.to ?? '' }
      const prior = comparablePreviousRange(requested.from, requested.to)

      try {
        const [response, priorResponse] = await Promise.all([
          getWebsiteMetrics(idToken, currentProject.id, range),
          prior
            ? getWebsiteMetrics(idToken, currentProject.id, prior).catch(() => null)
            : Promise.resolve(null),
        ])
        setMetrics(response.metrics)
        const resolved = response.metrics.range
        setPreviousMetrics(
          prior && resolved.from === requested.from && resolved.to === requested.to
            ? (priorResponse?.metrics ?? null)
            : null,
        )
        setDateRange({ from: resolved.from, to: resolved.to })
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
    fetchMetrics(reportingMonthRange())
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
        <Button type="button" size="sm" onClick={handleApplyRange} disabled={status === 'loading'}>
          Apply
        </Button>
      </>
    ) : undefined,
  )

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
        <Card>
          <CardHeader>
            <CardTitle>Create a Project to Get Started</CardTitle>
            <CardDescription>
              Website analytics are tracked per project. Create your first project below.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-wrap items-end gap-3" onSubmit={handleCreateProject}>
              <Field className="min-w-55 flex-1">
                <FieldLabel htmlFor="project-name">Project name</FieldLabel>
                <Input
                  id="project-name"
                  type="text"
                  required
                  value={newProjectName}
                  onChange={(event) => setNewProjectName(event.target.value)}
                />
              </Field>
              <Button type="submit" disabled={creatingProject}>
                {creatingProject ? 'Creating...' : 'Create project'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
    )
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <header>
        <p className="text-sm text-muted-foreground">
          Active users, engagement, and top pages from Google Analytics for the selected date
          range.
        </p>
      </header>

      {status === 'loading' ? <WebsiteMetricsSkeleton /> : null}

      {status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to load website metrics</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {status === 'not-connected' ? (
        <Card>
          <CardHeader>
            <CardTitle>Connect Google Analytics</CardTitle>
            <CardDescription>
              Enter your GA4 property ID to start pulling website metrics.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <form className="flex flex-wrap items-end gap-3" onSubmit={handleConnect}>
              <Field className="min-w-55 flex-1">
                <FieldLabel htmlFor="property-id">GA4 property ID</FieldLabel>
                <Input
                  id="property-id"
                  type="text"
                  placeholder="e.g. 123456789"
                  required
                  value={propertyId}
                  onChange={(event) => setPropertyId(event.target.value)}
                />
              </Field>
              <Button type="submit" disabled={connecting}>
                {connecting ? 'Connecting...' : 'Connect'}
              </Button>
            </form>
            {connectError ? <p className="text-sm text-destructive">{connectError}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {status === 'loaded' && metrics ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Data note:</span>
            <span>
              Google Analytics activity for {metrics.range.from} to {metrics.range.to}.
              {isOverviewMonth(metrics.range.from, metrics.range.to)
                ? ''
                : ' This range is not the month shown on Overview.'}
            </span>
            <SyncStatusIndicator status={syncStatus} />
          </div>

          <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Website summary">
            <StatCard
              label="Active Users"
              value={formatNumber(metrics.summary.activeUsers)}
              tone="positive"
              change={compareMetric(
                metrics.summary.activeUsers,
                previousMetrics?.summary.activeUsers ?? null,
                'count',
                'upIsGood',
              )}
            />
            <StatCard
              label="New Users"
              value={formatNumber(metrics.summary.newUsers)}
              tone="positive"
              change={compareMetric(
                metrics.summary.newUsers,
                previousMetrics?.summary.newUsers ?? null,
                'count',
                'upIsGood',
              )}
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
              change={compareMetric(
                metrics.contactForm.unavailableReason ? null : metrics.contactForm.totalSubmissions,
                !previousMetrics || previousMetrics.contactForm.unavailableReason
                  ? null
                  : previousMetrics.contactForm.totalSubmissions,
                'count',
                'upIsGood',
              )}
            />
          </section>

          <section className="grid gap-6 2xl:grid-cols-3" aria-label="Website performance charts">
            {/* Month-over-month growth */}
            <Card>
              <CardHeader>
                <CardTitle>Growth, Month over Month</CardTitle>
                <CardDescription>
                  Active and new users for each of the last {metrics.growth.length} months.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <GrowthChart data={metrics.growth} series={GROWTH_SERIES} ariaLabel="Monthly active and new users trend" />
                <TableCollapsible label="View as table">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Month</TableHead>
                        <TableHead>Active users</TableHead>
                        <TableHead>New users</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.growth.map((point) => (
                        <TableRow key={point.month}>
                          <TableCell className="font-medium">{formatMonth(point.month)}</TableCell>
                          <TableCell>{formatNumber(point.activeUsers)}</TableCell>
                          <TableCell>{formatNumber(point.newUsers)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableCollapsible>
              </CardContent>
            </Card>

            {/* Traffic by channel over time */}
            <Card>
              <CardHeader>
                <CardTitle>Traffic by Channel</CardTitle>
                <CardDescription>
                  Where sessions came from, by month — the top {metrics.channelGrowth.channels.length > 1 ? metrics.channelGrowth.channels.length - 1 : metrics.channelGrowth.channels.length} channel
                  {metrics.channelGrowth.channels.length > 2 ? 's' : ''}
                  {metrics.channelGrowth.channels.includes('Other') ? ', everything else grouped as Other' : ''}.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <GrowthChart
                  data={metrics.channelGrowth.points}
                  series={metrics.channelGrowth.channels.map((channel, index) => ({
                    key: channel,
                    label: channel,
                    color: CHANNEL_SERIES_COLORS[index],
                  }))}
                  ariaLabel="Monthly sessions by traffic channel"
                />
                <TableCollapsible label="View as table">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Month</TableHead>
                        {metrics.channelGrowth.channels.map((channel) => (
                          <TableHead key={channel}>{channel}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.channelGrowth.points.map((point) => (
                        <TableRow key={point.month}>
                          <TableCell className="font-medium">{formatMonth(point.month)}</TableCell>
                          {metrics.channelGrowth.channels.map((channel) => (
                            <TableCell key={channel}>{formatNumber(Number(point[channel]) || 0)}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableCollapsible>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Contact Form Submissions</CardTitle>
                <CardDescription>
                  HubSpot submissions for {metrics.contactForm.form?.name || 'the configured website contact form'}.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {metrics.contactForm.unavailableReason ? (
                  <p className="text-sm text-muted-foreground">{metrics.contactForm.unavailableReason}</p>
                ) : (
                  <>
                    <GrowthChart
                      data={metrics.contactForm.byMonth}
                      series={CONTACT_FORM_SERIES}
                      ariaLabel="Monthly website contact form submissions"
                      type="bar"
                    />
                    {metrics.contactForm.recentSubmissions.length > 0 ? (
                      <TableCollapsible label="Recent submissions">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Submitted</TableHead>
                              <TableHead>Email</TableHead>
                              <TableHead>Page</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {metrics.contactForm.recentSubmissions.map((submission) => (
                              <TableRow key={submission.id}>
                                <TableCell>{formatDate(submission.submittedAt)}</TableCell>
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
                      </TableCollapsible>
                    ) : null}
                  </>
                )}
              </CardContent>
            </Card>
          </section>

          {/* Top Pages Table */}
          <Card>
            <CardHeader>
              <CardTitle>Top Pages &amp; Screens</CardTitle>
              <CardDescription>
                Views, active users, events, and bounce rate for the current period.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Page Title</TableHead>
                    <TableHead>Views</TableHead>
                    <TableHead>Active</TableHead>
                    <TableHead>Events</TableHead>
                    <TableHead>Bounce</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.topPages.map((page) => (
                    <TableRow key={`${page.pageTitle}-${page.url || 'no-url'}`}>
                      <TableCell className="font-medium">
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
            </CardContent>
          </Card>

          {metrics.notFoundWarning ? (
            <Alert>
              <TriangleAlert />
              <AlertTitle>404 Warning: {metrics.notFoundWarning.pageTitle}</AlertTitle>
              <AlertDescription>
                {formatNumber(metrics.notFoundWarning.views)} views &middot;{' '}
                {formatBounceRate(metrics.notFoundWarning.bounceRate)} bounce rate
              </AlertDescription>
            </Alert>
          ) : null}

          {metrics.pagesToActOn.largestEntryPoint ? (
            <section
              className={cn(
                'grid gap-4',
                metrics.pagesToActOn.fixFirst ? 'md:grid-cols-2' : 'grid-cols-1',
              )}
              aria-label="Pages to act on"
            >
              <Card>
                <CardHeader>
                  <CardDescription>Largest Entry Point</CardDescription>
                  <CardTitle>
                    <PageTitleLink
                      title={metrics.pagesToActOn.largestEntryPoint.pageTitle}
                      url={metrics.pagesToActOn.largestEntryPoint.url}
                    />
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-muted-foreground">
                  {formatNumber(metrics.pagesToActOn.largestEntryPoint.views)} views
                </CardContent>
              </Card>

              {metrics.pagesToActOn.fixFirst ? (
                <Card>
                  <CardHeader>
                    <CardDescription>Fix First</CardDescription>
                    <CardTitle>
                      <PageTitleLink
                        title={metrics.pagesToActOn.fixFirst.pageTitle}
                        url={metrics.pagesToActOn.fixFirst.url}
                      />
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-muted-foreground">
                    {formatNumber(metrics.pagesToActOn.fixFirst.views)} views &middot;{' '}
                    {formatBounceRate(metrics.pagesToActOn.fixFirst.bounceRate)} bounce rate
                  </CardContent>
                </Card>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  )
}
