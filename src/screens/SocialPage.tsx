'use client'

import { PageLoading } from '@/components/PageSkeletons'
import { formatDate } from '@/lib/formatDate'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { queryKeys, useLinkedInImports } from '@/hooks/useApiQueries'
import { CursorPreviewCard } from '@/components/CursorPreviewCard'
import type { DateRange } from '../services/metricsService'
import GrowthChart from '../components/GrowthChart'
import {
  getLinkedInConnection,
  startLinkedInConnect,
  syncLinkedIn,
  uploadLinkedInExport,
  type LinkedInConnection,
  type LinkedInImports,
} from '../services/linkedinImportService'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { ResponsiveTable } from '@/components/ResponsiveTable'
import { Skeleton } from '@/components/ui/skeleton'
import { compareMetric } from '@/lib/compare'
import { comparisonNote, rangeSoFar, reportingToday, type MonthRange } from '@/lib/monthRange'
import { dailyFigure, linkedinTrend, postFigures, type PeriodFigure } from '@/lib/linkedinStats'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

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

const numberFormatter = new Intl.NumberFormat('en-US')

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

// LinkedIn's "Post link" column, only when it's a real https LinkedIn URL —
// the export is a user-uploaded file, so its links are never trusted as-is.
function linkedInPostUrl(link: unknown): string | null {
  if (typeof link !== 'string') return null
  try {
    const url = new URL(link)
    const isLinkedIn = url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com')
    return url.protocol === 'https:' && isLinkedIn ? url.toString() : null
  } catch {
    return null
  }
}

// A figure from the export row, or null when that column isn't in it.
function postNumber(post: Record<string, unknown>, key: string): number | null {
  const value = post[key]
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// LinkedIn exports engagement rate as a fraction (0.052 = 5.2%).
function formatRate(value: number): string {
  return `${(value <= 1 ? value * 100 : value).toFixed(1)}%`
}

// The hover card for a post: its full text (the table truncates it to one
// line) and its figures. Text only — LinkedIn doesn't reliably serve post
// images to other sites, so none are shown.
function PostPreview({ post, title }: { post: Record<string, unknown>; title: string }) {
  const postedBy = typeof post.postedBy === 'string' && post.postedBy.trim() ? post.postedBy.trim() : null
  const engagement = postNumber(post, 'engagementRate')
  const stats = [
    { label: 'Impressions', value: postNumber(post, 'impressions') },
    { label: 'Clicks', value: postNumber(post, 'clicks') },
    { label: 'Likes', value: postNumber(post, 'likes') },
    { label: 'Comments', value: postNumber(post, 'comments') },
    { label: 'Reposts', value: postNumber(post, 'reposts') },
  ].filter((stat): stat is { label: string; value: number } => stat.value != null)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        LinkedIn post
        {typeof post.createdDate === 'string' ? ` · ${formatDate(post.createdDate)}` : ''}
        {postedBy ? ` · ${postedBy}` : ''}
      </p>
      <p className="line-clamp-[12] leading-relaxed whitespace-pre-line text-pretty">{title}</p>
      {stats.length > 0 || engagement != null ? (
        <dl className="grid grid-cols-3 gap-x-3 gap-y-2 border-t pt-3">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt className="text-xs text-muted-foreground">{stat.label}</dt>
              <dd className="font-semibold tabular-nums">{formatNumber(stat.value)}</dd>
            </div>
          ))}
          {engagement != null ? (
            <div>
              <dt className="text-xs text-muted-foreground">Engagement</dt>
              <dd className="font-semibold tabular-nums">{formatRate(engagement)}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </div>
  )
}

function PostTitle({ post }: { post: Record<string, unknown> }) {
  const title = String(post.postTitle ?? 'Untitled post')
  const url = linkedInPostUrl(post.postLink)
  const preview = <PostPreview post={post} title={title} />
  if (!url) {
    return (
      <CursorPreviewCard trigger={<span className="block truncate" />} content={preview}>
        {title}
      </CursorPreviewCard>
    )
  }
  return (
    <CursorPreviewCard
      content={preview}
      trigger={
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 underline-offset-4 hover:underline"
        />
      }
    >
      <span className="truncate">{title}</span>
      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">(opens LinkedIn in a new tab)</span>
    </CursorPreviewCard>
  )
}

// The trend chart's metric choices.
type TrendMetricKey = 'followers' | 'pageViews' | 'impressions'
const TREND_METRICS: Record<TrendMetricKey, { label: string; tab: string }> = {
  followers: { label: 'New followers', tab: 'Followers' },
  pageViews: { label: 'Page views', tab: 'Page views' },
  impressions: { label: 'Post impressions', tab: 'Impressions' },
}

// A fraction (0.052) as a percentage (5.2), for rate comparisons in points.
function asPercent(value: number | null): number | null {
  return value == null ? null : value * 100
}

function formatFigure(figure: PeriodFigure, format: (value: number) => string): string {
  return figure.value == null ? '—' : format(figure.value)
}

export default function SocialPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  // The applied period lives in the URL (the last two complete quarters when there's none).
  const { range: urlRange, setRange: setUrlRange } = useUrlDateRange()
  // The picker's dates. Apply, or a quick period, puts them in the URL.
  const [dateRange, setDateRange] = useState<DateRange>(urlRange)
  // Which LinkedIn metric the trend chart shows.
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('followers')

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  // LinkedIn Page Analytics. Two ways in, one destination: a live sync
  // from the Community Management API (lib/server/linkedin/sync.service.ts)
  // where the Page is connected, and the manual .xls upload otherwise —
  // both write the same stored shape, so everything below is worked out
  // from `linkedinImports` in the browser either way.
  // Cached for 5 minutes (see hooks/useApiQueries.ts), so coming back to
  // the page shows them at once. A failed read leaves the upload prompt
  // showing rather than a hard page error.
  const queryClient = useQueryClient()
  const linkedinQuery = useLinkedInImports()
  const linkedinImports: LinkedInImports | null = linkedinQuery.isError ? null : (linkedinQuery.data ?? null)
  const linkedinLoading = linkedinQuery.isPending
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Whether the workspace's LinkedIn Page is connected, which decides
  // between a Connect and a Sync button. Null while unknown; a failed read
  // just leaves the upload route showing rather than blocking the page.
  const [connection, setConnection] = useState<LinkedInConnection | null>(null)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    if (!idToken || !currentProject) return
    let cancelled = false
    getLinkedInConnection(idToken, currentProject.id)
      .then((next) => {
        if (!cancelled) setConnection(next)
      })
      .catch(() => {
        if (!cancelled) setConnection(null)
      })
    return () => {
      cancelled = true
    }
  }, [idToken, currentProject])

  // LinkedIn sends the member back to /social?linkedin=<outcome> after the
  // consent screen (see api/integrations/linkedin/callback). Reported here,
  // then stripped from the URL so a refresh doesn't repeat the toast.
  useEffect(() => {
    const outcome = new URLSearchParams(window.location.search).get('linkedin')
    if (!outcome) return

    if (outcome === 'connected') toast.success('LinkedIn Page connected. Sync to pull the latest figures.')
    else if (outcome === 'cancelled') toast.info('LinkedIn connection cancelled.')
    else if (outcome === 'expired') toast.error('That LinkedIn connection link had expired — please try again.')
    else toast.error('LinkedIn could not be connected.')

    const url = new URL(window.location.href)
    url.searchParams.delete('linkedin')
    window.history.replaceState({}, '', url.toString())
    // Re-read the status, since a successful callback changes it.
    if (idToken && currentProject) {
      getLinkedInConnection(idToken, currentProject.id).then(setConnection).catch(() => {})
    }
  }, [idToken, currentProject])

  // Hands the member off to LinkedIn's consent screen. A full navigation
  // rather than a popup: LinkedIn's callback has to land back on our own
  // origin to complete the exchange.
  async function handleConnectLinkedIn() {
    if (!idToken || !currentProject) return
    try {
      window.location.href = await startLinkedInConnect(idToken, currentProject.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start the LinkedIn connection')
    }
  }

  // Pulls from LinkedIn and replaces the stored followers/visitors/content
  // data — the live equivalent of uploading all three exports at once.
  //
  // Deliberately the full window LinkedIn serves (the last 12 months), not
  // the period on screen: a sync replaces each stored doc wholesale, so
  // syncing only the selected months would discard every day outside them.
  // Same shape as an upload — the stored data covers a window, and the
  // date picker slices it.
  async function handleSyncLinkedIn() {
    if (!idToken || !currentProject) return
    setSyncing(true)
    try {
      const to = new Date()
      const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000)
      const result = await syncLinkedIn(idToken, currentProject.id, {
        from: from.toISOString().slice(0, 10),
        to: to.toISOString().slice(0, 10),
      })
      toast.success(
        `Synced ${result.counts.posts} post${result.counts.posts === 1 ? '' : 's'} and ` +
          `${result.counts.followers} day${result.counts.followers === 1 ? '' : 's'} of Page data from LinkedIn.`,
      )
      if (result.note) toast.info(result.note)
      await queryClient.invalidateQueries({ queryKey: queryKeys.linkedinImports(currentProject.id) })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to sync from LinkedIn'
      toast.error(message)
      // A 409 means the token is gone or was never there; reflect that in
      // the button rather than leaving it offering a sync that can't work.
      if (message.includes('connect it again') || message.includes('not connected')) {
        setConnection((previous) => (previous ? { ...previous, connected: false } : previous))
      }
    } finally {
      setSyncing(false)
    }
  }

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !idToken || !currentProject) return

    setUploading(true)
    try {
      const imported = await uploadLinkedInExport(idToken, currentProject.id, file)
      toast.success(`Imported LinkedIn ${imported.kind} data from "${file.name}".`)
      // Read them again; the figures on screen stay until the new ones arrive.
      await queryClient.invalidateQueries({ queryKey: queryKeys.linkedinImports(currentProject.id) })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to import this file')
    } finally {
      setUploading(false)
    }
  }

  // The picker follows the URL's range, so Back/Forward and moving between
  // pages keep the period.
  useEffect(() => {
    setDateRange(urlRange)
  }, [urlRange])

  function handleApplyRange() {
    setUrlRange({ from: dateRange.from ?? '', to: dateRange.to ?? '' })
  }

  // `DateRangePicker` works in terms of `Date`s; `dateRange` itself stays
  // ISO-string based, like the URL.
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

  // LinkedIn content posts within the current date range, sorted by
  // impressions — declared here (not further down, after the early
  // returns below) since it's a hook and every hook in this component must
  // run unconditionally on every render.
  const topLinkedInPosts = useMemo(() => {
    const { from, to } = urlRange
    const posts = linkedinImports?.content?.posts ?? []
    return posts
      .filter((post) => {
        const date = typeof post.createdDate === 'string' ? post.createdDate : ''
        return date >= from && date <= to
      })
      .sort((a, b) => (Number(b.impressions) || 0) - (Number(a.impressions) || 0))
      .slice(0, 5)
  }, [linkedinImports, urlRange])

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

  // The date-range control only makes sense once there's a project — the
  // Website page's convention of putting the filter into the shared TopBar
  // via `usePageHeader`'s `actions` slot.
  const showDateRangeControls = Boolean(currentProject)
  usePageHeader(
    'Social',
    showDateRangeControls ? (
      <>
        <PeriodSelect
          from={dateRange.from ?? ''}
          to={dateRange.to ?? ''}
          onSelect={handlePeriodSelect}
        />
        <DateRangePicker range={dateRangePickerValue} onRangeChange={handleRangeChange} />
        <Button type="button" size="sm" onClick={handleApplyRange}>
          Apply
        </Button>
      </>
    ) : undefined,
  )

  if (projectLoading) {
    return (
      <PageLoading />
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Create a project to get started</CardTitle>
            <CardDescription>
              Social analytics are tracked per project. Create your first project below.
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

  const hasAnyLinkedInImport = Boolean(
    linkedinImports?.followers || linkedinImports?.content || linkedinImports?.visitors,
  )

  // Each figure for the applied period, compared like-for-like with the
  // previous period as far as the exports reach (see linkedinStats.ts).
  const today = reportingToday()
  const followers = dailyFigure(linkedinImports?.followers?.daily, 'totalFollowers', urlRange, today)
  const pageViews = dailyFigure(linkedinImports?.visitors?.daily, 'totalPageViewsTotal', urlRange, today)
  const uniqueVisitors = dailyFigure(linkedinImports?.visitors?.daily, 'totalUniqueVisitorsTotal', urlRange, today)
  const impressions = dailyFigure(linkedinImports?.content?.daily, 'impressionsTotal', urlRange, today)
  const { published, engagement } = postFigures(
    linkedinImports?.content?.posts,
    linkedinImports?.content?.daily,
    urlRange,
    today,
  )
  const trend = linkedinTrend(
    [
      { key: 'followers', label: 'New followers', rows: linkedinImports?.followers?.daily, field: 'totalFollowers' },
      { key: 'pageViews', label: 'Page views', rows: linkedinImports?.visitors?.daily, field: 'totalPageViewsTotal' },
      { key: 'impressions', label: 'Post impressions', rows: linkedinImports?.content?.daily, field: 'impressionsTotal' },
    ],
    urlRange,
    today,
  )
  const lastImportNote = [followers, pageViews, impressions].map((f) => f.note).find((note) => note?.includes('last import'))

  // Audience breakdowns (Location/Job function/Seniority/Industry/Company
  // size) aren't a time series in LinkedIn's export — they're a snapshot as
  // of whenever the file was downloaded, so these are the top row of each
  // category from the most recent import, not filtered by the date range.
  const topLocation = linkedinImports?.followers?.breakdowns.location?.[0] ?? null
  const topIndustry = linkedinImports?.followers?.breakdowns.industry?.[0] ?? null

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <header>
        <p className="text-sm text-muted-foreground">
          LinkedIn Page analytics for the selected date range.
        </p>
      </header>

      {hasAnyLinkedInImport ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Data note:</span>
          <span>
            {rangeSoFar(urlRange)}. {comparisonNote(urlRange, true)}
            {lastImportNote ? ` Imported data runs ${lastImportNote.replace(/^To /, 'to ')}.` : ''}
          </span>
        </div>
      ) : null}

      {/* LinkedIn Page Analytics — synced live from the Community Management
          API where the Page is connected, uploaded by hand otherwise. */}
      <Card>
        <CardHeader>
          <CardTitle>LinkedIn Page Analytics</CardTitle>
          <CardAction className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xls,.xlsx"
              className="hidden"
              onChange={handleFileSelected}
            />
            {/* Connect/Sync only appears where a LinkedIn app is actually
                configured for this deployment. */}
            {connection?.configured ? (
              connection.connected ? (
                <Button type="button" disabled={syncing} onClick={handleSyncLinkedIn}>
                  {syncing ? 'Syncing...' : 'Sync from LinkedIn'}
                </Button>
              ) : (
                <Button type="button" onClick={handleConnectLinkedIn}>
                  Connect LinkedIn Page
                </Button>
              )
            ) : null}
            {/* The .xls upload is the fallback now, not the usual route: one
                sync fetches the same three kinds live. It stays reachable
                only while the Page isn't connected — a deployment with no
                LinkedIn app, or a connection that has lapsed — so there is
                always a way to get data in. */}
            {!connection?.connected ? (
              <Button
                type="button"
                variant="outline"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? 'Importing...' : 'Import LinkedIn export'}
              </Button>
            ) : null}
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {linkedinLoading ? (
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
          ) : !hasAnyLinkedInImport ? (
            <p className="text-muted-foreground">
              {connection?.connected
                ? 'No LinkedIn data yet. Press “Sync from LinkedIn” above to pull followers, visitors and content for the last 12 months.'
                : connection?.configured
                  ? 'No LinkedIn data yet. Connect the LinkedIn Page above to sync it, or import a Followers, Content, or Visitors export from the Page’s Analytics tab — the file type is detected automatically.'
                  : 'No LinkedIn data imported yet. Download a Followers, Content, or Visitors export from your LinkedIn Page’s Analytics tab and import it above — the file type is detected automatically.'}
            </p>
          ) : (
            <>
              <section className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3" aria-label="LinkedIn summary">
                <StatCard
                  label="New followers"
                  value={formatFigure(followers, formatNumber)}
                  suppressed={followers.value == null}
                  helper={followers.note ?? undefined}
                  tone="neutral"
                  comparedWith={followers.comparedWith}
                  change={compareMetric(followers.value, followers.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Page views"
                  value={formatFigure(pageViews, formatNumber)}
                  suppressed={pageViews.value == null}
                  helper={
                    pageViews.note ??
                    (uniqueVisitors.value != null ? `${formatNumber(uniqueVisitors.value)} unique visitors` : undefined)
                  }
                  tone="neutral"
                  comparedWith={pageViews.comparedWith}
                  change={compareMetric(pageViews.value, pageViews.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Post impressions"
                  value={formatFigure(impressions, formatNumber)}
                  suppressed={impressions.value == null}
                  helper={impressions.note ?? undefined}
                  tone="neutral"
                  comparedWith={impressions.comparedWith}
                  change={compareMetric(impressions.value, impressions.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Engagement rate"
                  value={formatFigure(engagement, formatRate)}
                  suppressed={engagement.value == null}
                  helper={engagement.note ?? 'Likes, comments and reposts per impression'}
                  tone="neutral"
                  comparedWith={engagement.comparedWith}
                  change={compareMetric(
                    asPercent(engagement.value),
                    asPercent(engagement.previous),
                    'percent',
                    'upIsGood',
                  )}
                />
                <StatCard
                  label="Posts published"
                  value={formatFigure(published, formatNumber)}
                  suppressed={published.value == null}
                  helper={published.note ?? undefined}
                  tone="neutral"
                  comparedWith={published.comparedWith}
                  change={compareMetric(published.value, published.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Top follower location"
                  value={topLocation ? topLocation.label : '—'}
                  textValue
                  suppressed={!topLocation}
                  helper={topLocation ? `${formatNumber(topLocation.count)} followers · as of last import` : undefined}
                  tone="neutral"
                />
              </section>

              {topIndustry ? (
                <p className="text-muted-foreground">
                  Top follower industry (as of last import): <span className="font-medium text-foreground">{topIndustry.label}</span>{' '}
                  ({formatNumber(topIndustry.count)} followers)
                </p>
              ) : null}

              {linkedinImports?.content ? (
                <div className="flex flex-col gap-2">
                  <p className="font-medium">Top posts in this date range</p>
                  {topLinkedInPosts.length > 0 ? (
                    <ResponsiveTable
                      ariaLabel="Top posts in this date range"
                      rows={topLinkedInPosts}
                      rowKey={(post) => String(post.id)}
                      columns={[
                        {
                          key: 'post',
                          header: 'Post',
                          mobile: 'title',
                          className: 'max-w-80 font-medium',
                          cell: (post) => <PostTitle post={post} />,
                        },
                        { key: 'posted', header: 'Posted', mobile: 'meta', cell: (post) => formatDate(post.createdDate as string | undefined) },
                        { key: 'impressions', header: 'Impressions', align: 'right', cell: (post) => formatNumber(Number(post.impressions) || 0) },
                        { key: 'likes', header: 'Likes', align: 'right', cell: (post) => formatNumber(Number(post.likes) || 0) },
                        { key: 'comments', header: 'Comments', align: 'right', cell: (post) => formatNumber(Number(post.comments) || 0) },
                      ]}
                    />
                  ) : (
                    <p className="text-muted-foreground">No posts in this date range.</p>
                  )}
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {hasAnyLinkedInImport && trend.points.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>LinkedIn growth</CardTitle>
            <CardDescription>
              {TREND_METRICS[trendMetric].label}, by {trend.granularity}.
            </CardDescription>
            <CardAction>
              <Tabs value={trendMetric} onValueChange={(value) => setTrendMetric(value as TrendMetricKey)}>
                <TabsList aria-label="Metric">
                  {(Object.keys(TREND_METRICS) as TrendMetricKey[]).map((key) => (
                    <TabsTrigger key={key} value={key}>
                      {TREND_METRICS[key].tab}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </CardAction>
          </CardHeader>
          <CardContent>
            <GrowthChart
              data={trend.points}
              series={[{ key: trendMetric, label: TREND_METRICS[trendMetric].label, color: 'var(--chart-1)' }]}
              xKey="period"
              granularity={trend.granularity}
              ariaLabel={`LinkedIn ${TREND_METRICS[trendMetric].label.toLowerCase()} by ${trend.granularity}`}
            />
          </CardContent>
        </Card>
      ) : null}
    </main>
  )
}
