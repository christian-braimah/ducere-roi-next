'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { getSocialMetrics, type DateRange, type SocialMetrics } from '../services/metricsService'
import {
  getLinkedInImports,
  uploadLinkedInExport,
  type LinkedInDailyRow,
  type LinkedInImports,
} from '../services/linkedinImportService'
import { Badge } from '@/components/ui/badge'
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

      <section className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Loading social summary">
        {Array.from({ length: 3 }).map((_, index) => (
          <Card key={index} className="min-h-[108px] gap-1.5 rounded-[3px] px-3.5 py-3 shadow-none ring-0">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="mt-auto h-3 w-24" />
          </Card>
        ))}
      </section>

      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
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

function formatUploadedAt(iso: string | undefined): string | null {
  if (!iso) return null
  return new Date(iso).toLocaleString()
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
  const [uploadMessage, setUploadMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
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
    setUploadMessage(null)
    try {
      const imported = await uploadLinkedInExport(idToken, currentProject.id, file)
      setUploadMessage({ type: 'success', text: `Imported LinkedIn ${imported.kind} data from "${file.name}".` })
      await fetchLinkedInImports()
    } catch (err) {
      setUploadMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to import this file',
      })
    } finally {
      setUploading(false)
    }
  }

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
    <main className="mx-auto w-full max-w-[1180px] px-4 py-6">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-foreground">Social</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          HubSpot contacts and leads whose original traffic source was social media, for the
          selected date range.
        </p>
      </header>

      {/* LinkedIn Page Analytics — manually imported (see header comment on
          the LinkedIn state above for why this isn't live yet). Rendered
          independent of the HubSpot status below. */}
      <Card className="mb-4 gap-3 rounded-[3px] px-5 py-4 shadow-none ring-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold text-foreground">LinkedIn Page Analytics</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Manually imported from LinkedIn Page Analytics exports, until live API access is
              approved.
            </p>
          </div>
          <div className="flex items-center gap-2">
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
              className="h-9.5 rounded-[3px]"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? 'Importing...' : 'Import LinkedIn export'}
            </Button>
          </div>
        </div>

        {uploadMessage ? (
          <p className={`text-xs ${uploadMessage.type === 'error' ? 'text-destructive' : 'text-positive'}`}>
            {uploadMessage.text}
          </p>
        ) : null}

        {linkedinLoading ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-[108px] rounded-[3px]" />
            ))}
          </div>
        ) : !hasAnyLinkedInImport ? (
          <p className="text-xs text-muted-foreground">
            No LinkedIn data imported yet. Download a Followers, Content, or Visitors export from
            your LinkedIn Page&apos;s Analytics tab and import it above — the file type is
            detected automatically.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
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

            <section className="grid grid-cols-1 gap-3 md:grid-cols-4" aria-label="LinkedIn summary">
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
              <p className="text-xs text-muted-foreground">
                Top follower industry (as of last import): <span className="font-medium text-foreground">{topIndustry.label}</span>{' '}
                ({formatNumber(topIndustry.count)} followers)
              </p>
            ) : null}

            {linkedinImports?.content ? (
              <div>
                <p className="mb-2 text-xs font-medium text-foreground">Top posts in this date range</p>
                {topLinkedInPosts.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                          Post
                        </TableHead>
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                          Posted
                        </TableHead>
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                          Impressions
                        </TableHead>
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                          Likes
                        </TableHead>
                        <TableHead className="text-[10px] tracking-wide text-muted-foreground uppercase">
                          Comments
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {topLinkedInPosts.map((post) => (
                        <TableRow key={String(post.id)} className="hover:bg-transparent">
                          <TableCell className="max-w-80 truncate font-medium text-foreground">
                            {String(post.postTitle ?? 'Untitled post')}
                          </TableCell>
                          <TableCell>{post.createdDate ? String(post.createdDate) : '—'}</TableCell>
                          <TableCell>{formatNumber(Number(post.impressions) || 0)}</TableCell>
                          <TableCell>{formatNumber(Number(post.likes) || 0)}</TableCell>
                          <TableCell>{formatNumber(Number(post.comments) || 0)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-xs text-muted-foreground">No posts in this date range.</p>
                )}
              </div>
            ) : null}
          </>
        )}
      </Card>

      {status === 'loading' ? <SocialMetricsSkeleton /> : null}

      {status === 'error' ? (
        <Card className="rounded-[3px] px-5 py-4 shadow-none ring-0">
          <p className="text-xs text-destructive">{errorMessage}</p>
        </Card>
      ) : null}

      {status === 'not-connected' ? (
        <Card className="gap-2 rounded-[3px] px-5 py-4 shadow-none ring-0">
          <h2 className="text-[17px] font-semibold text-foreground">HubSpot isn&apos;t connected</h2>
          <p className="text-xs text-muted-foreground">
            This app connects to HubSpot with one account-wide Service Key set at deploy time,
            not a key entered here. Set the <code>HUBSPOT_SERVICE_KEY</code> environment variable
            and redeploy to start pulling social contact metrics.
          </p>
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

          <section className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Social summary">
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

          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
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
                      <TableCell>{contact.email || '—'}</TableCell>
                      <TableCell>{contact.network}</TableCell>
                      <TableCell>{contact.createdAt ? new Date(contact.createdAt).toLocaleDateString() : '—'}</TableCell>
                      <TableCell>{contact.lifecycleStage || 'Unknown'}</TableCell>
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
