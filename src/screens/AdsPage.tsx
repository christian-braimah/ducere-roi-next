'use client'

import { PageLoading } from '@/components/PageSkeletons'
import { StatusPill } from '@/components/StatusPill'
import { formatDate, formatDateTime } from '@/lib/formatDate'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ChartColumn, ChartLine, CircleAlert, Info } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { SpendChart, type SpendChartMetric, type SpendChartView } from '@/components/advertising/SpendChart'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore'
import { ChangeBadge } from '@/components/overview/ChangeBadge'
import {
  getAdvertisingInsights,
  getSyncStatus,
  type AdvertisingInsights,
  type DateRange,
  type SyncStatus,
} from '../services/metricsService'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { comparablePreviousRange, comparisonLabel, comparisonNote, rangeSoFar, type MonthRange } from '@/lib/monthRange'

type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

// Mirrors the real "loaded" layout below so the loading state reserves the
// same shape/space instead of jumping the page around — same rationale as
// WebsitePage's / SocialPage's skeletons.
function AdvertisingInsightsSkeleton() {
  return (
    <>
      <Card aria-label="Loading advertising summary">
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Card key={index}>
                <CardHeader>
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-7 w-16" />
                </CardHeader>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center gap-4">
              <Skeleton className="h-4 flex-[3]" />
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

function fromDateInputValue(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

const numberFormatter = new Intl.NumberFormat('en-US')
const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const preciseCurrencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
})

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

function formatCurrency(value: number) {
  return currencyFormatter.format(value)
}

type SeriesTotals = {
  spend: number | null
  clicks: number | null
  impressions: number | null
  costPerClick: number | null
  clickThroughRate: number | null
  /** Every point has a figure (from the export, or entered for the month). */
  spendComplete: boolean
  clicksComplete: boolean
  impressionsComplete: boolean
}

// Totals across the spend series' points, which take the export where it
// covers a month and the Google Ads report's monthly totals before it.
// Cost per click and click-through rate only use points that have both
// figures, so a month without clicks doesn't skew them.
function seriesTotals(series: AdvertisingInsights['spendSeries']): SeriesTotals {
  const points = series.points
  const total = (values: Array<number | null>) => {
    const known = values.filter((v): v is number => v != null)
    return known.length > 0 ? known.reduce((sum, v) => sum + v, 0) : null
  }
  const solid = (point: (typeof points)[number]) => point.source === 'export' || point.source === 'entered'
  const withClicks = points.filter((p) => p.cost != null && p.clicks != null)
  const withImpressions = points.filter((p) => p.clicks != null && p.impressions != null)
  const clicksForCpc = total(withClicks.map((p) => p.clicks))
  const impressionsForCtr = total(withImpressions.map((p) => p.impressions))
  return {
    spend: total(points.map((p) => p.cost)),
    clicks: total(points.map((p) => p.clicks)),
    impressions: total(points.map((p) => p.impressions)),
    costPerClick: clicksForCpc ? (total(withClicks.map((p) => p.cost)) ?? 0) / clicksForCpc : null,
    clickThroughRate: impressionsForCtr ? (total(withImpressions.map((p) => p.clicks)) ?? 0) / impressionsForCtr : null,
    spendComplete: points.every((p) => solid(p) && p.cost != null),
    clicksComplete: points.every((p) => solid(p) && p.clicks != null),
    impressionsComplete: points.every((p) => solid(p) && p.impressions != null),
  }
}

// A fraction (0.066) as a percentage (6.6), for rate comparisons in points.
function asPercent(value: number | null): number | null {
  return value == null ? null : value * 100
}

function formatRate(value: number) {
  return `${(value * 100).toFixed(1)}%`
}

function formatPreciseCurrency(value: number) {
  return preciseCurrencyFormatter.format(value)
}

function formatOrDash(value: number | null, formatter: (value: number) => string) {
  return value === null ? '—' : formatter(value)
}

function SyncStatusIndicator({ status }: { status: SyncStatus | null }) {
  if (!status || !status.connected) return null

  // Nothing synced yet: no badge rather than a "Not synced yet" one.
  if (!status.lastSyncedAt) return null

  const syncedAt = new Date(status.lastSyncedAt)
  const hoursAgo = (Date.now() - syncedAt.getTime()) / (1000 * 60 * 60)
  const isFresh = hoursAgo <= 24

  return (
    <StatusPill tone={isFresh ? 'positive' : 'caution'} dot title={`Google Ads data last synced ${formatDateTime(syncedAt)}`}>
      {isFresh ? 'Fresh' : 'Stale'} &middot; synced {formatDate(syncedAt)}
    </StatusPill>
  )
}

const TREND_METRIC_LABEL: Record<SpendChartMetric, string> = {
  spend: 'Spend',
  clicks: 'Clicks',
  costPerClick: 'Cost per click',
}

// A campaign's change in spend or clicks against the same campaign in the
// previous period. Only when the BigQuery export covers both periods
// (campaign figures exist nowhere else); a campaign new this period has
// nothing to compare.
function CampaignChange({
  campaign,
  previous,
  field,
}: {
  campaign: AdvertisingInsights['campaigns'][number]
  previous: AdvertisingInsights | null
  field: 'cost' | 'clicks'
}) {
  if (!previous) return null
  const before = previous.campaignInventory.rows.find((row) => row.campaignId === campaign.campaignId)
  if (!before) return null
  const change = compareMetric(campaign[field], before[field], field === 'cost' ? 'usd' : 'count', field === 'cost' ? 'neutral' : 'upIsGood')
  return change ? <ChangeBadge change={change} /> : null
}

// The search terms table, 8 rows at a time with "Show more".
function SearchTermsTable({ terms }: { terms: AdvertisingInsights['searchTerms'] }) {
  const rows = useShowMore(terms)
  return (
    <div className="flex flex-col gap-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Search term</TableHead>
            <TableHead>Spend</TableHead>
            <TableHead>Clicks</TableHead>
            <TableHead>Cost / click</TableHead>
            <TableHead>Negative candidate</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.shown.map((term) => (
            <TableRow key={term.searchTerm}>
              <TableCell className="font-medium">{term.searchTerm}</TableCell>
              <TableCell>{formatCurrency(term.spend)}</TableCell>
              <TableCell>{formatNumber(term.clicks)}</TableCell>
              <TableCell>{formatOrDash(term.costPerClick, formatPreciseCurrency)}</TableCell>
              <TableCell>{term.negativeCandidate ? <StatusPill tone="caution">Review</StatusPill> : null}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ShowMoreFooter {...rows} />
    </div>
  )
}

export default function AdsPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [status, setStatus] = useState<PageStatus>('loading')
  const [insights, setInsights] = useState<AdvertisingInsights | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)

  const { range: urlRange, setRange: setUrlRange } = useUrlDateRange()
  const [spendView, setSpendView] = useState<SpendChartView>('line')
  const [trendMetric, setTrendMetric] = useState<SpendChartMetric>('spend')
  // The picker's dates. Apply, or a quick period, puts them in the URL.
  const [dateRange, setDateRange] = useState<DateRange>(urlRange)
  const [previousInsights, setPreviousInsights] = useState<AdvertisingInsights | null>(null)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  const fetchInsights = useCallback(
    async (range: DateRange) => {
      if (!idToken || !currentProject) return
      setStatus('loading')
      setErrorMessage(null)
      setPreviousInsights(null)

      const requested = { from: range.from ?? '', to: range.to ?? '' }
      const prior = comparablePreviousRange(requested.from, requested.to)

      try {
        const [response, priorResponse] = await Promise.all([
          getAdvertisingInsights(idToken, currentProject.id, range),
          prior
            ? getAdvertisingInsights(idToken, currentProject.id, prior).catch(() => null)
            : Promise.resolve(null),
        ])
        setInsights(response.insights)
        const resolved = response.insights.range
        setPreviousInsights(
          prior && resolved.from === requested.from && resolved.to === requested.to
            ? (priorResponse?.insights ?? null)
            : null,
        )
        setDateRange({ from: resolved.from, to: resolved.to })
        setStatus('loaded')
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load advertising data'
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
    fetchInsights(urlRange)
  }, [fetchInsights, urlRange])

  function handleApplyRange() {
    const next = { from: dateRange.from ?? '', to: dateRange.to ?? '' }
    // Same range as the URL: just reload it.
    if (next.from === urlRange.from && next.to === urlRange.to) fetchInsights(urlRange)
    else setUrlRange(next)
  }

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

  // Read once per visit: loading the insights doesn't change it (only the
  // Google Ads sync route records a sync), so it isn't re-asked on every
  // status change (twice per date range before).
  useEffect(() => {
    if (!idToken) return
    getSyncStatus(idToken, 'google-ads')
      .then(setSyncStatus)
      .catch(() => setSyncStatus(null))
  }, [idToken])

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

  // Shown beside each change badge, e.g. "vs Q2 2026".
  const compareLabel = insights && previousInsights ? comparisonLabel(insights.range) : null
  // Spend before the BigQuery export began is unknown, so spend-based
  // changes are hidden when either period reaches before it.
  const coverageStart = insights?.coverage?.from ?? null
  const comparedRange = insights ? comparablePreviousRange(insights.range.from, insights.range.to) : null
  const rangeBeforeData = !!(insights && coverageStart && insights.range.from < coverageStart)
  const spendComparable = !coverageStart || (!rangeBeforeData && !(comparedRange && comparedRange.from < coverageStart))
  const previousSpendInsights = spendComparable ? previousInsights : null
  // Card totals come from the spend series, which fills months before the
  // export with the Google Ads report's monthly totals. A change shows only
  // when both periods have a figure for every month.
  const totals = insights ? seriesTotals(insights.spendSeries) : null
  const previousTotals = previousInsights ? seriesTotals(previousInsights.spendSeries) : null
  const change = (
    key: 'spend' | 'clicks' | 'costPerClick' | 'clickThroughRate',
    complete: (t: SeriesTotals) => boolean,
    unit: 'usd' | 'count' | 'percent',
    polarity: 'upIsGood' | 'downIsGood' | 'neutral',
  ) =>
    totals && previousTotals && complete(totals) && complete(previousTotals)
      ? unit === 'percent'
        ? compareMetric(asPercent(totals[key]), asPercent(previousTotals[key]), unit, polarity)
        : compareMetric(totals[key], previousTotals[key], unit, polarity)
      : null

  const showDateRangeControls = Boolean(currentProject) && status !== 'not-connected'
  usePageHeader(
    'Advertising',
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
      <PageLoading>
        <AdvertisingInsightsSkeleton />
      </PageLoading>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Create a project to get started</CardTitle>
            <CardDescription>
              Advertising insights are tracked per project. Create your first project below.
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
          Google Ads spend, clicks and campaigns for the selected date range, with GA4 sessions.
        </p>
      </header>

      {status === 'loading' ? <AdvertisingInsightsSkeleton /> : null}

      {status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to load advertising data</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {status === 'not-connected' ? (
        <Card>
          <CardHeader>
            <CardTitle>Google Ads isn&apos;t configured</CardTitle>
            <CardDescription>
              This app queries one account-wide BigQuery dataset (the output of BigQuery Data
              Transfer Service for Google Ads) set at deploy time, not a dataset ID entered here.
              Set the <code>GOOGLE_ADS_BIGQUERY_DATASET_ID</code> environment variable and redeploy
              to start pulling advertising insights.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {status === 'loaded' && insights ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Data note:</span>
            <span>
              {rangeSoFar(insights.range)}. {comparisonNote(insights.range, previousInsights != null)}
            </span>
            <SyncStatusIndicator status={syncStatus} />
          </div>

          {/* Ad performance */}
          <Card>
            <CardHeader>
              <CardTitle>Ad performance</CardTitle>
              <CardDescription>Spend and clicks across all Google Ads campaigns.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Advertising summary">
                <StatCard
                variant="filled"
                  label="Total spend"
                  value={formatOrDash(totals?.spend ?? null, formatCurrency)}
                  helper={totals?.spendComplete === false ? 'Some months have no figure' : undefined}
                  tone="neutral"
                  comparedWith={compareLabel}
                  change={change('spend', (t) => t.spendComplete, 'usd', 'neutral')}
                />
                <StatCard
                variant="filled"
                  label="Clicks"
                  value={formatOrDash(totals?.clicks ?? null, formatNumber)}
                  helper={totals?.clicksComplete === false ? 'Some months have no figure' : undefined}
                  tone="neutral"
                  comparedWith={compareLabel}
                  change={change('clicks', (t) => t.clicksComplete, 'count', 'upIsGood')}
                />
                <StatCard
                variant="filled"
                  label="Cost per click"
                  value={formatOrDash(totals?.costPerClick ?? null, formatPreciseCurrency)}
                  tone="neutral"
                  comparedWith={compareLabel}
                  change={change('costPerClick', (t) => t.spendComplete && t.clicksComplete, 'usd', 'downIsGood')}
                />
                <StatCard
                variant="filled"
                  label="Click-through rate"
                  value={formatOrDash(totals?.clickThroughRate ?? null, formatRate)}
                  helper={totals?.impressions != null ? `${formatNumber(totals.impressions)} impressions` : undefined}
                  tone="neutral"
                  comparedWith={compareLabel}
                  change={change('clickThroughRate', (t) => t.clicksComplete && t.impressionsComplete, 'percent', 'upIsGood')}
                />
              </section>

              {insights.staleNotice ? (
                <Alert>
                  <Info />
                  <AlertTitle>Partial</AlertTitle>
                  <AlertDescription>{insights.staleNotice}</AlertDescription>
                </Alert>
              ) : null}
            </CardContent>
          </Card>

          {/* Spend, clicks or cost per click over the selected range */}
          <Card>
            <CardHeader>
              <CardTitle>Ad trends</CardTitle>
              <CardDescription>
                Google Ads {TREND_METRIC_LABEL[trendMetric].toLowerCase()}, by {insights.spendSeries.granularity}.
              </CardDescription>
              <CardAction className="flex flex-wrap items-center justify-end gap-2">
                <Tabs value={trendMetric} onValueChange={(value) => setTrendMetric(value as SpendChartMetric)}>
                  <TabsList aria-label="Metric">
                    {(Object.keys(TREND_METRIC_LABEL) as SpendChartMetric[]).map((metric) => (
                      <TabsTrigger key={metric} value={metric}>
                        {TREND_METRIC_LABEL[metric]}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                <Tabs value={spendView} onValueChange={(value) => setSpendView(value as SpendChartView)}>
                  <TabsList aria-label="Chart type">
                    <TabsTrigger value="line" aria-label="Line chart" title="Line chart">
                      <ChartLine />
                    </TabsTrigger>
                    <TabsTrigger value="bar" aria-label="Bar chart" title="Bar chart">
                      <ChartColumn />
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </CardAction>
            </CardHeader>
            <CardContent>
              <SpendChart series={insights.spendSeries} view={spendView} metric={trendMetric} />
            </CardContent>
          </Card>

          {/* Campaigns run in the selected range */}
          <Card>
            <CardHeader>
              <CardTitle>Campaigns</CardTitle>
              <CardDescription>
                Campaigns that ran in this period, by spend
                {rangeBeforeData && coverageStart ? `, from ${formatDate(coverageStart)}` : ''}
                {compareLabel && previousSpendInsights ? `. Changes ${compareLabel}` : ''}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {insights.campaigns.length > 0 ? (
                <div className="grid gap-6 md:grid-cols-3">
                  {insights.campaigns.map((campaign) => (
                    <Card key={campaign.campaignId} size="sm">
                      <CardHeader>
                        <CardTitle>{campaign.campaignName}</CardTitle>
                        <CardAction>
                          <StatusPill>{campaign.channelType}</StatusPill>
                        </CardAction>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-1 text-muted-foreground">
                        <div className="flex items-center justify-between gap-2">
                          <span>Spend</span>
                          <span className="flex items-center gap-2">
                            <CampaignChange campaign={campaign} previous={previousSpendInsights} field="cost" />
                            <span className="font-medium text-foreground">{formatCurrency(campaign.cost)}</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span>Clicks</span>
                          <span className="flex items-center gap-2">
                            <CampaignChange campaign={campaign} previous={previousSpendInsights} field="clicks" />
                            <span className="font-medium text-foreground">{formatNumber(campaign.clicks)}</span>
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Cost per click</span>
                          <span className="font-medium text-foreground">
                            {formatOrDash(campaign.costPerClick, formatPreciseCurrency)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Sessions</span>
                          <span className="font-medium text-foreground">
                            {campaign.sessions === null ? '—' : formatNumber(campaign.sessions)}
                          </span>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground">No campaigns ran in this date range.</p>
              )}
            </CardContent>
          </Card>

          {/* Campaign Inventory */}
          <Card>
            <CardHeader>
              <CardTitle>Campaign inventory</CardTitle>
              <CardDescription>Every campaign in the Google Ads export for this period.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Spend</TableHead>
                    <TableHead>Impressions</TableHead>
                    <TableHead>Clicks</TableHead>
                    <TableHead>Cost / click</TableHead>
                    <TableHead>Conversions</TableHead>
                    <TableHead>Sessions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {insights.campaignInventory.rows.map((row) => (
                    <TableRow key={row.campaignId}>
                      <TableCell className="font-medium">{row.campaignName}</TableCell>
                      <TableCell>{row.channelType}</TableCell>
                      <TableCell>{formatCurrency(row.cost)}</TableCell>
                      <TableCell>{formatNumber(row.impressions)}</TableCell>
                      <TableCell>{formatNumber(row.clicks)}</TableCell>
                      <TableCell>{formatOrDash(row.costPerClick, formatPreciseCurrency)}</TableCell>
                      <TableCell>{formatNumber(row.conversions)}</TableCell>
                      <TableCell>{row.sessions === null ? '—' : formatNumber(row.sessions)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-semibold">Total</TableCell>
                    <TableCell />
                    <TableCell className="font-semibold">
                      {formatCurrency(insights.campaignInventory.total.cost)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.campaignInventory.total.impressions)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.campaignInventory.total.clicks)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatOrDash(insights.campaignInventory.total.costPerClick, formatPreciseCurrency)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.campaignInventory.total.conversions)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {insights.campaignInventory.total.sessions === null
                        ? '—'
                        : formatNumber(insights.campaignInventory.total.sessions)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Search Terms */}
          <Card>
            <CardHeader>
              <CardTitle>Search terms</CardTitle>
              <CardDescription>Top search terms by spend.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              {insights.searchTerms.length > 0 ? (
                <SearchTermsTable terms={insights.searchTerms} />
              ) : (
                <p className="text-muted-foreground">
                  No search-term data available (this account may not have search campaigns).
                </p>
              )}

              <Alert>
                <Info />
                <AlertTitle>About &quot;Negative candidate&quot;</AlertTitle>
                <AlertDescription>
                  Flagged terms had meaningful spend/clicks with zero Ads-reported conversions — a
                  signal worth reviewing, not a verdict. Confirm before adding as a negative keyword.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </>
      ) : null}

    </main>
  )
}
