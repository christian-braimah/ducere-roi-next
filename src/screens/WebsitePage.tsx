'use client'

import { PageLoading } from '@/components/PageSkeletons'
import { StatusPill } from '@/components/StatusPill'
import { formatDate, formatDateTime } from '@/lib/formatDate'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import GrowthChart, { type TrendSeries } from '../components/GrowthChart'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { CHANNEL_STALE_TIME_MS, queryKeys, useSyncStatus, useWebsiteMetrics } from '@/hooks/useApiQueries'
import { Updating } from '@/components/Updating'
import { errorText, needsReload, pageStatus } from '@/lib/pageStatus'
import { PagePreviewLink } from '@/components/PagePreviewLink'
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore'
import { ChangeBadge } from '@/components/overview/ChangeBadge'
import { ResponsiveTable } from '@/components/ResponsiveTable'
import {
  connectGoogleAnalytics,
  type BlogPost,
  type CityTraffic,
  type ChartGranularity,
  type DateRange,
  type SyncStatus,
} from '../services/metricsService'
import { ChevronDown, CircleAlert, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { compareMetric } from '@/lib/compare'
import {
  bucketLabel,
  comparableFigures,
  comparablePreviousRange,
  comparisonLabel,
  comparisonNote,
  rangeSoFar,
  type MonthRange,
} from '@/lib/monthRange'


// Mirrors the real "loaded" layout below (4 stat cards + the top-pages
// table) so the loading state reserves the same shape/space instead of
// jumping the page around once real data arrives — a skeleton communicates
// "content is coming, here's roughly what/where" better than a bare spinner
// for a content-shaped wait like this one.
function WebsiteMetricsSkeleton() {
  return (
    <>
      <Skeleton className="h-4 w-64" />

      <section className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4" aria-label="Loading website summary">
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

// Heading for the first column of a chart's "View as table".
const STEP_HEADING: Record<ChartGranularity, string> = { day: 'Day', week: 'Week', month: 'Month' }

// Series colours, in order: blue, light grey, plum (see SERIES_COLORS in
// styles.css).
const GROWTH_SERIES: TrendSeries[] = [
  { key: 'activeUsers', label: 'Active users', color: 'var(--chart-1)' },
  { key: 'newUsers', label: 'New users', color: 'var(--chart-3)' },
]

// Traffic-by-channel shows 2 named channels + "Other" (see
// TOP_CHANNEL_COUNT in googleAnalytics.service.ts), in palette order.
const CHANNEL_SERIES_COLORS = ['var(--chart-1)', 'var(--chart-3)', 'var(--chart-4)']
const CONTACT_FORM_SERIES: TrendSeries[] = [
  { key: 'submissions', label: 'Submissions', color: 'var(--chart-1)' },
]

const numberFormatter = new Intl.NumberFormat('en-US')

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

// "/about" from a page's URL (with any query string), so pages sharing a
// <title> can be told apart.
function pagePath(url: string): string {
  try {
    const parsed = new URL(url, 'https://placeholder.invalid')
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return url
  }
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
      className="text-foreground underline-offset-4 hover:underline"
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

  // Nothing synced yet: no badge rather than a "Not synced yet" one.
  if (!status.lastSyncedAt) return null

  const syncedAt = new Date(status.lastSyncedAt)
  const hoursAgo = (Date.now() - syncedAt.getTime()) / (1000 * 60 * 60)
  const isFresh = hoursAgo <= 24

  return (
    <StatusPill tone={isFresh ? 'positive' : 'caution'} dot title={`GA4 data last synced ${formatDateTime(syncedAt)}`}>
      {isFresh ? 'Fresh' : 'Stale'} &middot; synced {formatDate(syncedAt)}
    </StatusPill>
  )
}

const BOT_REASON_LABEL: Record<NonNullable<CityTraffic['likelyBot']>, string> = {
  dataCentre: 'Data centre location',
  noEngagement: 'Almost no engagement',
}

function formatPercent(fraction: number) {
  return `${Math.round(fraction * 100)}%`
}

type TrafficFilter = 'people' | 'bots' | 'all'
type MarketFilter = 'all' | 'serviceArea' | 'outside'

// A small segmented control, styled like the Table / Chart switch.
function FilterToggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Tabs value={value} onValueChange={(next) => onChange(next as T)}>
        <TabsList>
          {options.map((option) => (
            <TabsTrigger key={option.value} value={option.value}>
              {option.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  )
}

// Active users per city with the channel that brought most of them. Rows
// that look like crawlers (cloud data-centre towns, or traffic that never
// engages) are flagged rather than removed from the data: GA4's own totals
// include them. Filters narrow the top 100 cities; 8 show at first, with
// more on request.
function UsersByCityCard({ cities }: { cities: CityTraffic[] }) {
  const [traffic, setTraffic] = useState<TrafficFilter>('all')
  const [market, setMarket] = useState<MarketFilter>('all')

  const flagged = cities.filter((c) => c.likelyBot)
  const flaggedUsers = flagged.reduce((sum, c) => sum + c.activeUsers, 0)
  const matching = cities.filter(
    (c) =>
      (traffic === 'all' || (traffic === 'bots' ? !!c.likelyBot : !c.likelyBot)) &&
      (market === 'all' || (market === 'serviceArea' ? c.inServiceArea : !c.inServiceArea)),
  )
  const rows = useShowMore(matching)
  const { shown } = rows
  const matchingUsers = matching.reduce((sum, c) => sum + c.activeUsers, 0)

  // A new filter starts the list from the top again.
  function changeTraffic(next: TrafficFilter) {
    setTraffic(next)
    rows.reset()
  }
  function changeMarket(next: MarketFilter) {
    setMarket(next)
    rows.reset()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Users by city</CardTitle>
        <CardDescription>
          Top cities by active users, and the source most of their visits came from.
          {flagged.length > 0
            ? ` ${formatNumber(flaggedUsers)} users from ${flagged.length} ${flagged.length === 1 ? 'city look' : 'cities look'} like bots or crawlers, and are still counted in GA4's totals.`
            : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <FilterToggle
            label="Traffic"
            value={traffic}
            onChange={changeTraffic}
            options={[
              { value: 'all', label: 'All' },
              { value: 'people', label: 'People' },
              { value: 'bots', label: 'Likely bots' },
            ]}
          />
          <FilterToggle
            label="Market"
            value={market}
            onChange={changeMarket}
            options={[
              { value: 'all', label: 'All' },
              { value: 'serviceArea', label: 'Service area' },
              { value: 'outside', label: 'Outside' },
            ]}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {matching.length === 0
            ? 'No cities match these filters.'
            : `${formatNumber(matchingUsers)} active users across ${matching.length} ${matching.length === 1 ? 'city' : 'cities'}. Service area is Orange County, CA and Clark County, NV.`}
        </p>
        {shown.length > 0 ? (
          <ResponsiveTable
            ariaLabel="Users by city"
            rows={shown}
            rowKey={(city) => `${city.city}|${city.region}|${city.country}`}
            columns={[
              {
                key: 'city',
                header: 'City',
                mobile: 'title',
                className: 'font-medium',
                cell: (city) => (
                  <>
                    {city.city}
                    {city.region && city.region !== '(not set)' ? (
                      <span className="text-muted-foreground">, {city.region}</span>
                    ) : null}
                    {city.inServiceArea ? (
                      <StatusPill tone="brand" className="ml-2">
                        Service area
                      </StatusPill>
                    ) : null}
                  </>
                ),
              },
              { key: 'users', header: 'Active users', label: 'Users', align: 'right', cell: (city) => formatNumber(city.activeUsers) },
              { key: 'source', header: 'Top source', cell: (city) => city.topSource ?? '—', mobile: 'meta' },
              { key: 'engaged', header: 'Engaged', align: 'right', cell: (city) => formatPercent(city.engagementRate) },
              {
                key: 'traffic',
                header: 'Traffic',
                cell: (city) =>
                  city.likelyBot ? (
                    <StatusPill tone="caution" title={BOT_REASON_LABEL[city.likelyBot]}>
                      Likely bots
                    </StatusPill>
                  ) : (
                    <span className="text-muted-foreground">People</span>
                  ),
              },
            ]}
          />
        ) : null}
        <ShowMoreFooter {...rows} />
      </CardContent>
    </Card>
  )
}

// "1:31" for 91 seconds.
function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(Math.round(seconds % 60)).padStart(2, '0')}`
}

// Per-post performance for the blog (pages under /blog/), busiest first,
// 8 at a time. Views carry a change badge against the same post in the
// previous period, when there is one.
function BlogPerformanceCard({
  posts,
  previous,
  previousFrom,
  comparedWith,
}: {
  posts: BlogPost[]
  previous: BlogPost[] | null
  /** First day of the comparison period, when there is one. */
  previousFrom: string | null
  comparedWith: string | null
}) {
  const rows = useShowMore(posts)
  const previousViews = new Map((previous ?? []).map((post) => [post.path, post.views]))
  const totalViews = posts.reduce((sum, post) => sum + post.views, 0)
  const totalEntrances = posts.reduce((sum, post) => sum + post.entrances, 0)
  // Only compare a post that was live for the whole previous period; one
  // first read partway through had fewer days to collect views.
  const liveAllPrevious = (post: BlogPost) =>
    previousFrom != null && post.firstViewed != null && post.firstViewed <= previousFrom

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blog performance</CardTitle>
        <CardDescription>
          {posts.length > 0
            ? `${posts.length} ${posts.length === 1 ? 'post' : 'posts'} read: ${formatNumber(totalViews)} views, and ${formatNumber(totalEntrances)} visits that started on a post.`
            : 'No blog posts were read in this period.'}
          {comparedWith && previous ? ` Changes ${comparedWith}.` : ''}
        </CardDescription>
      </CardHeader>
      {posts.length > 0 ? (
        <CardContent className="flex flex-col gap-3">
          <ResponsiveTable
            ariaLabel="Blog performance"
            rows={rows.shown}
            rowKey={(post) => post.path}
            columns={[
              {
                key: 'post',
                header: 'Post',
                mobile: 'title',
                className: 'font-medium whitespace-normal min-w-56',
                cell: (post) => (
                  <>
                    <PageTitleLink title={post.title} url={post.url} />
                    <span className="mt-0.5 block text-xs font-normal break-all text-muted-foreground">
                      {post.path}
                      {post.firstViewed && !liveAllPrevious(post) ? ` · First read ${formatDate(post.firstViewed)}` : ''}
                    </span>
                  </>
                ),
              },
              {
                key: 'views',
                header: 'Views',
                align: 'right',
                cell: (post) => {
                  const change =
                    previous && liveAllPrevious(post)
                      ? compareMetric(post.views, previousViews.get(post.path) ?? null, 'count', 'upIsGood')
                      : null
                  return (
                    <span className="inline-flex flex-wrap items-center justify-end gap-2">
                      {formatNumber(post.views)}
                      {change ? <ChangeBadge change={change} /> : null}
                    </span>
                  )
                },
              },
              { key: 'readers', header: 'Readers', align: 'right', cell: (post) => formatNumber(post.readers) },
              {
                key: 'time',
                header: 'Avg. time',
                headerTitle: 'Average engagement time per reader',
                align: 'right',
                cell: (post) => formatDuration(post.avgEngagementSeconds),
              },
              {
                key: 'entrances',
                header: 'Entrances',
                headerTitle: 'Visits that started on this post, e.g. from search, email or LinkedIn',
                align: 'right',
                mobile: 'hidden',
                cell: (post) => formatNumber(post.entrances),
              },
            ]}
          />
          <ShowMoreFooter {...rows} />
        </CardContent>
      ) : null}
    </Card>
  )
}

export default function WebsitePage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const queryClient = useQueryClient()

  // Seeded with the URL's range (the last two complete quarters by default),
  // then kept in sync with the range the backend actually used.
  const { range: urlRange, setRange: setUrlRange } = useUrlDateRange()
  // The picker's dates. Apply, or a quick period, puts them in the URL.
  const [dateRange, setDateRange] = useState<DateRange>(urlRange)

  const [propertyId, setPropertyId] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  // The URL's range decides what's loaded, so Back/Forward and moving
  // between pages keep the period. Cached for 5 minutes (see
  // hooks/useApiQueries.ts), and asked separately from the earlier period
  // it's compared with, so the figures show without waiting for that.
  const metricsQuery = useWebsiteMetrics(urlRange)
  const priorRange = comparablePreviousRange(urlRange.from, urlRange.to)
  const priorQuery = useWebsiteMetrics(priorRange)
  const metrics = metricsQuery.data ?? null
  // Only the earlier period that matches the figures on screen (none while
  // either side is still the last range's); a failed one just drops badges.
  const previousMetrics = comparableFigures(metrics, priorQuery.data)
  const comparisonPending = priorRange != null && priorQuery.isFetching
  const status = pageStatus(metricsQuery)
  const errorMessage = metricsQuery.error ? errorText(metricsQuery.error, 'Unable to load metrics') : null
  // A new range (or a reload) is loading behind the figures on screen.
  const updating = status === 'loaded' && metricsQuery.isFetching
  const syncStatus = useSyncStatus('google-analytics').data ?? null

  const resolvedRange = metricsQuery.isPlaceholderData ? null : metrics?.range
  useEffect(() => {
    setDateRange(urlRange)
  }, [urlRange])
  useEffect(() => {
    if (resolvedRange) setDateRange({ from: resolvedRange.from, to: resolvedRange.to })
  }, [resolvedRange])

  function handleApplyRange() {
    const next = { from: dateRange.from ?? '', to: dateRange.to ?? '' }
    if (next.from !== urlRange.from || next.to !== urlRange.to) {
      setUrlRange(next)
      return
    }
    // Same range as the URL (e.g. Apply right after a quick period, which
    // already loaded it): ask again only what failed or has gone stale.
    const now = Date.now()
    if (needsReload(metricsQuery, now, CHANNEL_STALE_TIME_MS)) void metricsQuery.refetch()
    if (priorRange && needsReload(priorQuery, now, CHANNEL_STALE_TIME_MS)) void priorQuery.refetch()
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

  // A quick period loads at once; dates picked in the calendar wait for Apply.
  function handlePeriodSelect(range: MonthRange) {
    setDateRange(range)
    setUrlRange(range)
  }

  function handleRangeChange(next: DateRangeValue) {
    setDateRange({ from: toDateInputValue(next.from), to: toDateInputValue(next.to) })
  }

  // Connect Google Analytics
  async function handleConnect(event: FormEvent) {
    event.preventDefault()
    if (!idToken || !propertyId.trim()) return
    setConnecting(true)
    setConnectError(null)
    try {
      await connectGoogleAnalytics(idToken, propertyId.trim())
      // Ask again, now connected: every range of this project's figures, and
      // the "last synced" note.
      await Promise.all([
        currentProject ? queryClient.invalidateQueries({ queryKey: queryKeys.websiteMetricsAll(currentProject.id) }) : null,
        queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus('google-analytics') }),
      ])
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
  // Shown beside each change badge, e.g. "vs Q2 2026".
  const compareLabel = metrics && previousMetrics ? comparisonLabel(metrics.range) : null

  const showDateRangeControls = Boolean(currentProject) && status !== 'not-connected'
  usePageHeader(
    'Website',
    showDateRangeControls ? (
      <>
        <PeriodSelect
          from={dateRange.from ?? ''}
          to={dateRange.to ?? ''}
          onSelect={handlePeriodSelect}
          disabled={status === 'loading' || metricsQuery.isFetching}
        />
        <DateRangePicker range={dateRangePickerValue} onRangeChange={handleRangeChange} />
        <Button type="button" size="sm" onClick={handleApplyRange} disabled={status === 'loading' || metricsQuery.isFetching}>
          Apply
        </Button>
      </>
    ) : undefined,
  )

  if (projectLoading) {
    return (
      <PageLoading>
        <WebsiteMetricsSkeleton />
      </PageLoading>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Create a project to get started</CardTitle>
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
        <Updating active={updating} className="flex flex-col gap-8">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Data note:</span>
            <span>
              {rangeSoFar(metrics.range)}. {comparisonNote(metrics.range, previousMetrics != null || comparisonPending)}
            </span>
            <SyncStatusIndicator status={syncStatus} />
          </div>

          <section className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4" aria-label="Website summary">
            <StatCard
              label="Active users"
              value={formatNumber(metrics.summary.activeUsers)}
              tone="positive"
              comparedWith={compareLabel}
              change={compareMetric(
                metrics.summary.activeUsers,
                previousMetrics?.summary.activeUsers ?? null,
                'count',
                'upIsGood',
              )}
            />
            <StatCard
              label="New users"
              value={formatNumber(metrics.summary.newUsers)}
              tone="positive"
              comparedWith={compareLabel}
              change={compareMetric(
                metrics.summary.newUsers,
                previousMetrics?.summary.newUsers ?? null,
                'count',
                'upIsGood',
              )}
            />
            <StatCard
              label="Top page views"
              value={metrics.summary.topPage ? formatNumber(metrics.summary.topPage.views) : '—'}
              helper={metrics.summary.topPage?.pageTitle || 'No page data in range'}
              tone="neutral"
              suppressed={!metrics.summary.topPage}
            />
            <StatCard
              label="Contact form submissions"
              value={formatNumber(metrics.contactForm.totalSubmissions)}
              helper={
                metrics.contactForm.unavailableReason
                  ? metrics.contactForm.unavailableReason
                  : `${formatNumber(metrics.contactForm.uniqueContacts)} unique email${metrics.contactForm.uniqueContacts === 1 ? '' : 's'}`
              }
              tone={metrics.contactForm.unavailableReason ? 'neutral' : 'positive'}
              suppressed={Boolean(metrics.contactForm.unavailableReason)}
              comparedWith={compareLabel}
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

          <section className="grid gap-6 lg:grid-cols-2" aria-label="Website performance charts">
            {/* User growth over the selected range: full width, the other two in a row below. */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>User growth</CardTitle>
                <CardDescription>
                  Active and new users, by {metrics.growth.granularity}.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <GrowthChart
                  data={metrics.growth.points}
                  series={GROWTH_SERIES}
                  xKey="period"
                  granularity={metrics.growth.granularity}
                  ariaLabel={`Active and new users per ${metrics.growth.granularity}`}
                />
                <TableCollapsible label="View as table">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{STEP_HEADING[metrics.growth.granularity]}</TableHead>
                        <TableHead>Active users</TableHead>
                        <TableHead>New users</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.growth.points.map((point) => (
                        <TableRow key={point.period}>
                          <TableCell className="font-medium">
                            {bucketLabel(point.period, metrics.growth.granularity, true)}
                          </TableCell>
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
                <CardTitle>Traffic by channel</CardTitle>
                <CardDescription>
                  Sessions by source, by {metrics.channelGrowth.granularity}.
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
                  xKey="period"
                  granularity={metrics.channelGrowth.granularity}
                  ariaLabel={`Sessions by traffic channel per ${metrics.channelGrowth.granularity}`}
                />
                <TableCollapsible label="View as table">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{STEP_HEADING[metrics.channelGrowth.granularity]}</TableHead>
                        {metrics.channelGrowth.channels.map((channel) => (
                          <TableHead key={channel}>{channel}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.channelGrowth.points.map((point) => (
                        <TableRow key={point.period}>
                          <TableCell className="font-medium">
                            {bucketLabel(point.period, metrics.channelGrowth.granularity, true)}
                          </TableCell>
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
                <CardTitle>Contact form submissions</CardTitle>
                <CardDescription>
                  Website contact form, by {metrics.contactForm.granularity}.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {metrics.contactForm.unavailableReason ? (
                  <p className="text-sm text-muted-foreground">{metrics.contactForm.unavailableReason}</p>
                ) : (
                  <>
                    <GrowthChart
                      data={metrics.contactForm.byPeriod}
                      series={CONTACT_FORM_SERIES}
                      xKey="period"
                      granularity={metrics.contactForm.granularity}
                      ariaLabel={`Website contact form submissions per ${metrics.contactForm.granularity}`}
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
                                      className="text-foreground underline-offset-4 hover:underline"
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
              <CardTitle>Top pages &amp; screens</CardTitle>
              <CardDescription>Views, active users, and events for the current period.</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveTable
                ariaLabel="Top pages and screens"
                rows={metrics.topPages}
                rowKey={(page) => `${page.pageTitle}-${page.url || 'no-url'}`}
                columns={[
                  {
                    key: 'title',
                    header: 'Page title',
                    mobile: 'title',
                    className: 'font-medium whitespace-normal min-w-56',
                    cell: (page) => (
                      <>
                        <PageTitleLink title={page.pageTitle} url={page.url} />
                        {page.url ? (
                          <span className="mt-0.5 block text-xs font-normal break-all text-muted-foreground">{pagePath(page.url)}</span>
                        ) : null}
                      </>
                    ),
                  },
                  { key: 'views', header: 'Views', align: 'right', cell: (page) => formatNumber(page.views) },
                  { key: 'active', header: 'Active', align: 'right', cell: (page) => formatNumber(page.activeUsers) },
                  { key: 'events', header: 'Events', align: 'right', cell: (page) => formatNumber(page.events) },
                ]}
              />
            </CardContent>
          </Card>

          {metrics.blogs ? (
            <BlogPerformanceCard
              posts={metrics.blogs}
              previous={previousMetrics?.blogs ?? null}
              previousFrom={previousMetrics?.range.from ?? null}
              comparedWith={compareLabel}
            />
          ) : null}

          {metrics.usersByCity && metrics.usersByCity.length > 0 ? <UsersByCityCard cities={metrics.usersByCity} /> : null}

          {metrics.notFoundWarning ? (
            <Alert>
              <TriangleAlert />
              <AlertTitle>404 warning: {metrics.notFoundWarning.pageTitle}</AlertTitle>
              <AlertDescription>{formatNumber(metrics.notFoundWarning.views)} views</AlertDescription>
            </Alert>
          ) : null}

          {metrics.pagesToActOn.largestEntryPoint ? (
            <section aria-label="Pages to act on">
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
            </section>
          ) : null}
        </Updating>
      ) : null}
    </main>
  )
}
