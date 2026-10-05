'use client'

import { formatDate, formatDateTime } from '@/lib/formatDate'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Info, TriangleAlert, CircleAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { DailySpendChart } from '@/components/advertising/DailySpendChart'
import {
  getAdvertisingInsights,
  getSyncStatus,
  type AdvertisingInsights,
  type DateRange,
  type SyncStatus,
} from '../services/metricsService'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Spinner } from '@/components/ui/spinner'
import { Skeleton } from '@/components/ui/skeleton'
import { compareMetric } from '@/lib/compare'
import { comparisonLabel, comparisonNote, comparablePreviousRange, type MonthRange } from '@/lib/monthRange'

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
    <Badge variant={isFresh ? 'default' : 'outline'} title={`Google Ads data last synced ${formatDateTime(syncedAt)}`}>
      {isFresh ? 'Fresh' : 'Stale'} &middot; synced {formatDate(syncedAt)}
    </Badge>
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

  useEffect(() => {
    if (!idToken) return
    getSyncStatus(idToken, 'google-ads')
      .then(setSyncStatus)
      .catch(() => setSyncStatus(null))
  }, [idToken, status])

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
          Google Ads spend reconciled against HubSpot-verified qualified leads and GA4 sessions
          for the selected date range.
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
            <CardTitle>Google Ads Isn&apos;t Configured</CardTitle>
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
              Google Ads activity for {formatDate(insights.range.from)} to {formatDate(insights.range.to)}.{' '}
              {comparisonNote(insights.range, previousInsights != null)}
              {coverageStart && rangeBeforeData
                ? ` Google Ads data starts ${formatDate(coverageStart)}, so spend before then isn't included and spend changes aren't shown.`
                : coverageStart && !spendComparable
                  ? ` Spend changes aren't shown: the comparison period starts before the Google Ads data (${formatDate(coverageStart)}).`
                  : ''}
            </span>
            <SyncStatusIndicator status={syncStatus} />
          </div>

          {/* Advertising Insight */}
          <Card>
            <CardHeader>
              <CardTitle>Advertising Insight</CardTitle>
              <CardDescription>
                HubSpot CRM is the governing source for lead quality — Ads conversions alone can
                overcount.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Advertising summary">
                <StatCard
                  label="Cost / Qualified Lead"
                  value={formatOrDash(insights.topStats.costPerQualifiedLead, formatCurrency)}
                  tone="neutral"
                  comparedWith={compareLabel}
                  change={compareMetric(
                    insights.topStats.costPerQualifiedLead,
                    previousSpendInsights?.topStats.costPerQualifiedLead ?? null,
                    'usd',
                    'downIsGood',
                  )}
                />
                <StatCard
                  label="Qualified Leads"
                  value={formatNumber(insights.topStats.qualifiedLeads)}
                  tone="positive"
                  comparedWith={compareLabel}
                  change={compareMetric(
                    insights.topStats.qualifiedLeads,
                    previousInsights?.topStats.qualifiedLeads ?? null,
                    'count',
                    'upIsGood',
                  )}
                />
                <StatCard
                  label="Display Waste"
                  value={formatCurrency(insights.topStats.displayWaste)}
                  helper={insights.topStats.displayWaste > 0 ? 'spend with no qualified leads' : undefined}
                  tone="warning"
                  comparedWith={compareLabel}
                  change={compareMetric(
                    insights.topStats.displayWaste,
                    previousSpendInsights?.topStats.displayWaste ?? null,
                    'usd',
                    'downIsGood',
                  )}
                />
                <StatCard
                  label="Governing Source"
                  value="CRM"
                  helper={insights.topStats.governingSource}
                  tone="neutral"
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

          {/* Spend by Day */}
          <Card>
            <CardHeader>
              <CardTitle>Spend by Day</CardTitle>
              <CardDescription>
                Google Ads spend for each day in this range. Hover a bar for that day&apos;s spend and clicks.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DailySpendChart range={insights.range} days={insights.dailySpend} coverageStart={coverageStart} />
            </CardContent>
          </Card>

          {/* Top Performing Campaigns */}
          <Card>
            <CardHeader>
              <CardTitle>Top Performing Campaigns</CardTitle>
              <CardDescription>Ranked by qualified leads, then spend.</CardDescription>
            </CardHeader>
            <CardContent>
              {insights.topCampaigns.length > 0 ? (
                <div className="grid gap-6 md:grid-cols-3">
                  {insights.topCampaigns.map((campaign) => (
                    <Card key={campaign.campaignId} size="sm">
                      <CardHeader>
                        <CardTitle>{campaign.campaignName}</CardTitle>
                        <CardAction>
                          <Badge variant="outline">{campaign.channelType}</Badge>
                        </CardAction>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-1 text-muted-foreground">
                        <div className="flex justify-between">
                          <span>Spend</span>
                          <span className="font-medium text-foreground">{formatCurrency(campaign.cost)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Sessions</span>
                          <span className="font-medium text-foreground">
                            {campaign.sessions === null ? '—' : formatNumber(campaign.sessions)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Qualified leads</span>
                          <span className="font-medium text-foreground">{formatNumber(campaign.qualifiedLeads)}</span>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground">No campaigns in this date range.</p>
              )}
            </CardContent>
          </Card>

          {/* Campaign Inventory */}
          <Card>
            <CardHeader>
              <CardTitle>Campaign Inventory</CardTitle>
              <CardDescription>Every campaign active in the current period.</CardDescription>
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
                    <TableHead>Sessions</TableHead>
                    <TableHead>New Contacts</TableHead>
                    <TableHead>Qual. Leads</TableHead>
                    <TableHead>Cost / Lead</TableHead>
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
                      <TableCell>{row.sessions === null ? '—' : formatNumber(row.sessions)}</TableCell>
                      <TableCell>{formatNumber(row.newContacts)}</TableCell>
                      <TableCell>{formatNumber(row.qualifiedLeads)}</TableCell>
                      <TableCell>{formatOrDash(row.costPerLead, formatCurrency)}</TableCell>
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
                      {insights.campaignInventory.total.sessions === null
                        ? '—'
                        : formatNumber(insights.campaignInventory.total.sessions)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.campaignInventory.total.newContacts)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.campaignInventory.total.qualifiedLeads)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatOrDash(insights.campaignInventory.total.costPerLead, formatCurrency)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Conversion Reconciliation */}
          <Card>
            <CardHeader>
              <CardTitle>Conversion Reconciliation</CardTitle>
              <CardDescription>
                Google Ads&apos; self-reported conversions vs. HubSpot-verified qualified leads.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Ads Conversions</TableHead>
                    <TableHead>CRM Qual. Leads</TableHead>
                    <TableHead>Variance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {insights.conversionReconciliation.rows.map((row) => (
                    <TableRow key={row.campaignId}>
                      <TableCell className="font-medium">{row.campaignName}</TableCell>
                      <TableCell>{formatNumber(row.adsConversions)}</TableCell>
                      <TableCell>{formatNumber(row.crmQualifiedLeads)}</TableCell>
                      <TableCell>{row.variance > 0 ? `+${row.variance}` : row.variance}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-semibold">Total</TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.conversionReconciliation.total.adsConversions)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {formatNumber(insights.conversionReconciliation.total.crmQualifiedLeads)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {insights.conversionReconciliation.total.variance > 0
                        ? `+${insights.conversionReconciliation.total.variance}`
                        : insights.conversionReconciliation.total.variance}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>

              {insights.topStats.displayWaste > 0 ? (
                <Alert>
                  <TriangleAlert />
                  <AlertTitle>Display waste detected</AlertTitle>
                  <AlertDescription>
                    {formatCurrency(insights.topStats.displayWaste)} spent on Display-network campaigns
                    produced zero qualified leads this period.
                  </AlertDescription>
                </Alert>
              ) : null}
            </CardContent>
          </Card>

          {/* Search Terms */}
          <Card>
            <CardHeader>
              <CardTitle>Search Terms</CardTitle>
              <CardDescription>
                Top search terms by spend. Sessions and qualified leads aren&apos;t attributable at
                the term level — only spend/clicks are shown here.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              {insights.searchTerms.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Search Term</TableHead>
                      <TableHead>Spend</TableHead>
                      <TableHead>Clicks</TableHead>
                      <TableHead>Cost / Click</TableHead>
                      <TableHead>Negative Candidate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {insights.searchTerms.map((term) => (
                      <TableRow key={term.searchTerm}>
                        <TableCell className="font-medium">{term.searchTerm}</TableCell>
                        <TableCell>{formatCurrency(term.spend)}</TableCell>
                        <TableCell>{formatNumber(term.clicks)}</TableCell>
                        <TableCell>{formatOrDash(term.costPerClick, formatPreciseCurrency)}</TableCell>
                        <TableCell>
                          {term.negativeCandidate ? <Badge variant="outline">Review</Badge> : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-muted-foreground">
                  No search-term data available (this account may not have search campaigns).
                </p>
              )}

              <Alert>
                <Info />
                <AlertTitle>About &quot;Negative Candidate&quot;</AlertTitle>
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
