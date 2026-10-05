'use client'

import { formatDate, formatDateTime } from '@/lib/formatDate'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { CursorPreviewCard } from '@/components/CursorPreviewCard'
import { getSocialMetrics, type DateRange, type SocialMetrics } from '../services/metricsService'
import {
  getLinkedInImports,
  uploadLinkedInExport,
  type LinkedInDailyRow,
  type LinkedInImports,
} from '../services/linkedinImportService'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { CircleAlert, ExternalLink } from 'lucide-react'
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
import { comparisonLabel, comparisonNote, comparablePreviousRange, type MonthRange } from '@/lib/monthRange'

type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

// Mirrors the real "loaded" layout below (3 stat cards + two breakdown
// tables + the recent contacts table) so the loading state reserves the
// same shape/space instead of jumping the page around once real data
// arrives — same rationale as `WebsiteMetricsSkeleton` on the Website page.
function SocialMetricsSkeleton() {
  return (
    <>
      <Skeleton className="h-4 w-64" />

      <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading social summary">
        {Array.from({ length: 3 }).map((_, index) => (
          <Card key={index} size="sm">
            <CardHeader>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-16" />
            </CardHeader>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, cardIndex) => (
          <Card key={cardIndex}>
            <CardHeader>
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-48" />
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-4">
                  <Skeleton className="h-4 flex-[3]" />
                  <Skeleton className="h-4 flex-1" />
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-48" />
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

// Sums one numeric field across whatever daily rows fall within
// [from, to] — ISO 'YYYY-MM-DD' strings sort lexicographically the same as
// chronologically, so this is a plain string comparison, no Date parsing
// needed.
function sumInRange(rows: LinkedInDailyRow[] | undefined, key: string, from: string, to: string): number {
  if (!rows) return 0
  return rows
    .filter((row) => row.date >= from && row.date <= to)
    .reduce((sum, row) => sum + (Number(row[key]) || 0), 0)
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

function formatUploadedAt(iso: string | undefined): string | null {
  if (!iso) return null
  return formatDateTime(iso)
}

export default function SocialPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [status, setStatus] = useState<PageStatus>('loading')
  const [metrics, setMetrics] = useState<SocialMetrics | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Seeded with the current calendar month, the same window Overview uses,
  // then kept in sync with the range the backend actually used.
  const { range: urlRange, setRange: setUrlRange } = useUrlDateRange()
  // The picker's dates. Apply, or a quick period, puts them in the URL.
  const [dateRange, setDateRange] = useState<DateRange>(urlRange)
  const [previousMetrics, setPreviousMetrics] = useState<SocialMetrics | null>(null)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  // LinkedIn Page Analytics — manually-uploaded stopgap while the LinkedIn
  // API app is still pending LinkedIn's review (see linkedinImportService.ts
  // / lib/server/linkedin/parseImport.ts). Independent of the HubSpot
  // fetch/status above: it has its own loading state and isn't gated on
  // HubSpot being connected.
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
      // Non-fatal: the rest of the page (HubSpot data) still works without
      // LinkedIn imports, so this just leaves the upload prompt showing
      // rather than surfacing a hard page error.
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
          getSocialMetrics(idToken, currentProject.id, range),
          prior
            ? getSocialMetrics(idToken, currentProject.id, prior).catch(() => null)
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

  // The URL's range decides what's loaded, so Back/Forward and moving
  // between pages keep the period.
  useEffect(() => {
    setDateRange(urlRange)
    fetchMetrics(urlRange)
  }, [fetchMetrics, urlRange])

  function handleApplyRange() {
    const next = { from: dateRange.from ?? '', to: dateRange.to ?? '' }
    // Same range as the URL: just reload it.
    if (next.from === urlRange.from && next.to === urlRange.to) fetchMetrics(urlRange)
    else setUrlRange(next)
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
    const from = dateRange.from ?? ''
    const to = dateRange.to ?? '9999-12-31'
    const posts = linkedinImports?.content?.posts ?? []
    return posts
      .filter((post) => {
        const date = typeof post.createdDate === 'string' ? post.createdDate : ''
        return date >= from && date <= to
      })
      .sort((a, b) => (Number(b.impressions) || 0) - (Number(a.impressions) || 0))
      .slice(0, 5)
  }, [linkedinImports, dateRange.from, dateRange.to])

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
  // Shown beside each change badge, e.g. "vs Q2 2026".
  const compareLabel = metrics && previousMetrics ? comparisonLabel(metrics.range) : null

  const showDateRangeControls = Boolean(currentProject) && status !== 'not-connected'
  usePageHeader(
    'Social',
    showDateRangeControls ? (
      <>
        <PeriodSelect
          from={dateRange.from ?? ''}
          to={dateRange.to ?? ''}
          onSelect={handlePeriodSelect}
          disabled={status === 'loading'}
        />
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

  const topNetwork = metrics && metrics.summary.byNetwork.length > 0 ? metrics.summary.byNetwork[0] : null
  const topLifecycleStage =
    metrics && metrics.summary.byLifecycleStage.length > 0 ? metrics.summary.byLifecycleStage[0] : null

  const linkedinFrom = dateRange.from ?? ''
  const linkedinTo = dateRange.to ?? '9999-12-31'
  const hasAnyLinkedInImport = Boolean(
    linkedinImports?.followers || linkedinImports?.content || linkedinImports?.visitors,
  )

  const newFollowersInRange = sumInRange(linkedinImports?.followers?.daily, 'totalFollowers', linkedinFrom, linkedinTo)
  const pageViewsInRange = sumInRange(linkedinImports?.visitors?.daily, 'totalPageViewsTotal', linkedinFrom, linkedinTo)
  const uniqueVisitorsInRange = sumInRange(
    linkedinImports?.visitors?.daily,
    'totalUniqueVisitorsTotal',
    linkedinFrom,
    linkedinTo,
  )
  const impressionsInRange = sumInRange(linkedinImports?.content?.daily, 'impressionsTotal', linkedinFrom, linkedinTo)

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
          HubSpot contacts and leads whose original traffic source was social media, for the
          selected date range.
        </p>
      </header>

      {/* LinkedIn Page Analytics — manually imported (see header comment on
          the LinkedIn state above for why this isn't live yet). Rendered
          independent of the HubSpot status below. */}
      <Card>
        <CardHeader>
          <CardTitle>LinkedIn Page Analytics</CardTitle>
          <CardDescription>
            Manually imported from LinkedIn Page Analytics exports, until live API access is
            approved.
          </CardDescription>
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
              <div className="flex flex-wrap items-center gap-2">
                {linkedinImports?.followers ? (
                  <Badge variant="secondary">
                    Followers updated {formatUploadedAt(linkedinImports.followers.uploadedAt)}
                  </Badge>
                ) : null}
                {linkedinImports?.visitors ? (
                  <Badge variant="secondary">
                    Visitors updated {formatUploadedAt(linkedinImports.visitors.uploadedAt)}
                  </Badge>
                ) : null}
                {linkedinImports?.content ? (
                  <Badge variant="secondary">
                    Content updated {formatUploadedAt(linkedinImports.content.uploadedAt)}
                  </Badge>
                ) : null}
              </div>

              <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="LinkedIn summary">
                <StatCard
                  label="New Followers"
                  value={linkedinImports?.followers ? formatNumber(newFollowersInRange) : '—'}
                  suppressed={!linkedinImports?.followers}
                  helper={linkedinImports?.followers ? undefined : 'Import a Followers export'}
                  tone="positive"
                />
                <StatCard
                  label="Page Views"
                  value={linkedinImports?.visitors ? formatNumber(pageViewsInRange) : '—'}
                  suppressed={!linkedinImports?.visitors}
                  helper={linkedinImports?.visitors ? `${formatNumber(uniqueVisitorsInRange)} unique visitors` : 'Import a Visitors export'}
                  tone="neutral"
                />
                <StatCard
                  label="Post Impressions"
                  value={linkedinImports?.content ? formatNumber(impressionsInRange) : '—'}
                  suppressed={!linkedinImports?.content}
                  helper={linkedinImports?.content ? undefined : 'Import a Content export'}
                  tone="neutral"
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

      {status === 'loading' ? <SocialMetricsSkeleton /> : null}

      {status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to load social metrics</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {status === 'not-connected' ? (
        <Card>
          <CardHeader>
            <CardTitle>HubSpot Isn&apos;t Connected</CardTitle>
            <CardDescription>
              This app connects to HubSpot with one account-wide Service Key set at deploy time,
              not a key entered here. Set the <code>HUBSPOT_SERVICE_KEY</code> environment variable
              and redeploy to start pulling social contact metrics.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {status === 'loaded' && metrics ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Data note:</span>
            <span>
              HubSpot social-sourced contacts for {formatDate(metrics.range.from)} to {formatDate(metrics.range.to)}.{' '}
              {comparisonNote(metrics.range, previousMetrics != null)}
            </span>
          </div>

          {metrics.truncated ? (
            <p className="text-sm text-muted-foreground">
              Showing the most recent 100 of {formatNumber(metrics.summary.totalSocialContacts)}{' '}
              social contacts; network/lifecycle breakdowns reflect this sample.
            </p>
          ) : null}

          <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Social summary">
            <StatCard
              label="Total Social Contacts"
              value={formatNumber(metrics.summary.totalSocialContacts)}
              tone="positive"
              comparedWith={compareLabel}
              change={compareMetric(
                metrics.summary.totalSocialContacts,
                previousMetrics?.summary.totalSocialContacts ?? null,
                'count',
                'upIsGood',
              )}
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

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>By Network</CardTitle>
                <CardDescription>Social contacts grouped by originating network.</CardDescription>
              </CardHeader>
              <CardContent>
                {metrics.summary.byNetwork.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Network</TableHead>
                        <TableHead>Contacts</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.summary.byNetwork.map((entry) => (
                        <TableRow key={entry.network}>
                          <TableCell className="font-medium">{entry.network}</TableCell>
                          <TableCell>{formatNumber(entry.count)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-muted-foreground">
                    No social-sourced contacts in this date range.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>By Lifecycle Stage</CardTitle>
                <CardDescription>Social contacts grouped by HubSpot lifecycle stage.</CardDescription>
              </CardHeader>
              <CardContent>
                {metrics.summary.byLifecycleStage.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Stage</TableHead>
                        <TableHead>Contacts</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {metrics.summary.byLifecycleStage.map((entry) => (
                        <TableRow key={entry.stage}>
                          <TableCell className="font-medium">{entry.stage}</TableCell>
                          <TableCell>{formatNumber(entry.count)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-muted-foreground">
                    No social-sourced contacts in this date range.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Recent Social Contacts</CardTitle>
              <CardDescription>
                Name, email, network, and lifecycle stage for the current period.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {metrics.contacts.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Network</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead>Lifecycle Stage</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metrics.contacts.map((contact) => (
                      <TableRow key={contact.id}>
                        <TableCell className="font-medium">{contact.name}</TableCell>
                        <TableCell>{contact.email || '—'}</TableCell>
                        <TableCell>{contact.network}</TableCell>
                        <TableCell>{formatDate(contact.createdAt)}</TableCell>
                        <TableCell>{contact.lifecycleStage || 'Unknown'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-muted-foreground">
                  No social-sourced contacts in this date range.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </main>
  )
}
