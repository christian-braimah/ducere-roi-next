'use client'

import { formatDate } from '@/lib/formatDate'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { CursorPreviewCard } from '@/components/CursorPreviewCard'
import type { DateRange } from '../services/metricsService'
import GrowthChart from '../components/GrowthChart'
import {
  getLinkedInImports,
  uploadLinkedInExport,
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

  // LinkedIn Page Analytics — manually-uploaded stopgap while the LinkedIn
  // API app is still pending LinkedIn's review (see linkedinImportService.ts
  // / lib/server/linkedin/parseImport.ts). Everything on this page is
  // worked out from these imports in the browser.
  const [linkedinImports, setLinkedinImports] = useState<LinkedInImports | null>(null)
  const [linkedinLoading, setLinkedinLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const fetchLinkedInImports = useCallback(async () => {
    if (!idToken || !currentProject) return
    setLinkedinLoading(true)
    try {
      const imports = await getLinkedInImports(idToken, currentProject.id)
      setLinkedinImports(imports)
    } catch {
      // Leaves the upload prompt showing rather than a hard page error.
      setLinkedinImports(null)
    } finally {
      setLinkedinLoading(false)
    }
  }, [idToken, currentProject])

  useEffect(() => {
    fetchLinkedInImports()
  }, [fetchLinkedInImports])

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !idToken || !currentProject) return

    setUploading(true)
    try {
      const imported = await uploadLinkedInExport(idToken, currentProject.id, file)
      toast.success(`Imported LinkedIn ${imported.kind} data from "${file.name}".`)
      await fetchLinkedInImports()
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
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <Spinner />
      </main>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Create a Project to Get Started</CardTitle>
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
          LinkedIn Page analytics from your imported exports, for the selected date range.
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

      {/* LinkedIn Page Analytics — manually imported (see header comment on
          the LinkedIn state above for why this isn't live yet). */}
      <Card>
        <CardHeader>
          <CardTitle>LinkedIn Page Analytics</CardTitle>
          <CardAction>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xls,.xlsx"
              className="hidden"
              onChange={handleFileSelected}
            />
            <Button
              type="button"
              variant="outline"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? 'Importing...' : 'Import LinkedIn export'}
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {linkedinLoading ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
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
              No LinkedIn data imported yet. Download a Followers, Content, or Visitors export from
              your LinkedIn Page&apos;s Analytics tab and import it above — the file type is
              detected automatically.
            </p>
          ) : (
            <>
              <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="LinkedIn summary">
                <StatCard
                  label="New Followers"
                  value={formatFigure(followers, formatNumber)}
                  suppressed={followers.value == null}
                  helper={followers.note ?? undefined}
                  tone="neutral"
                  comparedWith={followers.comparedWith}
                  change={compareMetric(followers.value, followers.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Page Views"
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
                  label="Post Impressions"
                  value={formatFigure(impressions, formatNumber)}
                  suppressed={impressions.value == null}
                  helper={impressions.note ?? undefined}
                  tone="neutral"
                  comparedWith={impressions.comparedWith}
                  change={compareMetric(impressions.value, impressions.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Engagement Rate"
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
                  label="Posts Published"
                  value={formatFigure(published, formatNumber)}
                  suppressed={published.value == null}
                  helper={published.note ?? undefined}
                  tone="neutral"
                  comparedWith={published.comparedWith}
                  change={compareMetric(published.value, published.previous, 'count', 'upIsGood')}
                />
                <StatCard
                  label="Top Follower Location"
                  value={topLocation ? topLocation.label : '—'}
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
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Post</TableHead>
                          <TableHead>Posted</TableHead>
                          <TableHead>Impressions</TableHead>
                          <TableHead>Likes</TableHead>
                          <TableHead>Comments</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {topLinkedInPosts.map((post) => (
                          <TableRow key={String(post.id)}>
                            <TableCell className="max-w-80 truncate font-medium">
                              <PostTitle post={post} />
                            </TableCell>
                            <TableCell>{formatDate(post.createdDate as string | undefined)}</TableCell>
                            <TableCell>{formatNumber(Number(post.impressions) || 0)}</TableCell>
                            <TableCell>{formatNumber(Number(post.likes) || 0)}</TableCell>
                            <TableCell>{formatNumber(Number(post.comments) || 0)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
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
            <CardTitle>LinkedIn Growth</CardTitle>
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
