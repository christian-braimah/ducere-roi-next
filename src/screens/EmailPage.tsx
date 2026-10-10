'use client'

import { guardLowVolumeRates, MIN_RATE_DELIVERIES } from '@/lib/rateGuard'
import { PageLoading } from '@/components/PageSkeletons'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import GrowthChart from '../components/GrowthChart'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { queryKeys, useEmailImport } from '@/hooks/useApiQueries'
import { uploadEmailExport, type EmailCampaign, type EmailImport } from '@/services/emailImportService'
import type { DateRange } from '@/services/metricsService'
import { compareMetric } from '@/lib/compare'
import { emailPeriod, emailTrend } from '@/lib/emailStats'
import { formatDate } from '@/lib/formatDate'
import { comparisonNote, rangeSoFar, reportingToday, type MonthRange } from '@/lib/monthRange'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ResponsiveTable } from '@/components/ResponsiveTable'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

const numberFormatter = new Intl.NumberFormat('en-US')

function formatNumber(value: number) {
  return numberFormatter.format(value)
}

function formatRate(value: number | null) {
  return value == null ? '—' : `${value.toFixed(1)}%`
}

function toDateInputValue(date: Date) {
  return date.toISOString().slice(0, 10)
}

// Parses 'yyyy-mm-dd' as a local calendar date (not UTC midnight) for the
// shadcn DateRangePicker's Date-based API.
function fromDateInputValue(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

// The trend chart's metric choices.
type TrendMetric = 'openRate' | 'clickRate' | 'delivered'
const TREND_METRICS: Record<TrendMetric, { label: string; tab: string }> = {
  openRate: { label: 'Open rate (%)', tab: 'Open rate' },
  clickRate: { label: 'Click rate (%)', tab: 'Click rate' },
  delivered: { label: 'Delivered', tab: 'Delivered' },
}

// Emails sent in the period, newest first, 8 at a time.
function EmailsTable({ emails }: { emails: EmailCampaign[] }) {
  const rows = useShowMore(emails)
  return (
    <div className="flex flex-col gap-3">
      <ResponsiveTable
        ariaLabel="Emails sent"
        rows={rows.shown}
        rowKey={(email) => `${email.sentAt}-${email.name}`}
        columns={[
          {
            key: 'email',
            header: 'Email',
            mobile: 'title',
            className: 'max-w-96 font-medium',
            cell: (email) => (
              <span className="line-clamp-2 whitespace-normal sm:block sm:truncate" title={email.name}>
                {email.name}
              </span>
            ),
          },
          { key: 'sent', header: 'Sent', mobile: 'meta', cell: (email) => formatDate(email.sentDate) },
          {
            key: 'delivered',
            header: 'Delivered',
            align: 'right',
            cell: (email) => (email.delivered == null ? '—' : formatNumber(email.delivered)),
          },
          { key: 'open', header: 'Open rate', label: 'Open', align: 'right', cell: (email) => formatRate(email.openRate) },
          { key: 'click', header: 'Click rate', label: 'Click', align: 'right', cell: (email) => formatRate(email.clickRate) },
        ]}
      />
      <ShowMoreFooter {...rows} />
    </div>
  )
}

// Email marketing from HubSpot's email dashboard export, uploaded here the
// same way LinkedIn exports are on the Social page. Everything below is
// worked out from that upload in the browser.
export default function EmailPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading } = useProject()

  const { range: urlRange, setRange: setUrlRange } = useUrlDateRange()
  // The picker's dates. Apply, or a quick period, puts them in the URL.
  const [dateRange, setDateRange] = useState<DateRange>(urlRange)
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('openRate')

  // Cached for 5 minutes (see hooks/useApiQueries.ts), so coming back to
  // the page shows it at once. A failed read shows the import prompt.
  const queryClient = useQueryClient()
  const importQuery = useEmailImport()
  const emailImport: EmailImport | null = importQuery.isError ? null : (importQuery.data ?? null)
  const loading = importQuery.isPending
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // The picker follows the URL's range, so Back/Forward and moving between
  // pages keep the period.
  useEffect(() => {
    setDateRange(urlRange)
  }, [urlRange])

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !idToken || !currentProject) return
    setUploading(true)
    try {
      const imported = await uploadEmailExport(idToken, currentProject.id, file)
      toast.success(`Imported ${imported.emails.length} emails from "${file.name}".`)
      // The upload answers with the stored import: no need to ask again.
      queryClient.setQueryData(queryKeys.emailImport(currentProject.id), imported)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to import this file')
    } finally {
      setUploading(false)
    }
  }

  const dateRangePickerValue: DateRangeValue = useMemo(
    () => ({
      from: fromDateInputValue(dateRange.from, new Date()),
      to: fromDateInputValue(dateRange.to, new Date()),
    }),
    [dateRange.from, dateRange.to],
  )

  function handlePeriodSelect(range: MonthRange) {
    setDateRange(range)
    setUrlRange(range)
  }

  usePageHeader(
    'Email',
    currentProject ? (
      <>
        <PeriodSelect from={dateRange.from ?? ''} to={dateRange.to ?? ''} onSelect={handlePeriodSelect} />
        <DateRangePicker
          range={dateRangePickerValue}
          onRangeChange={(next) => setDateRange({ from: toDateInputValue(next.from), to: toDateInputValue(next.to) })}
        />
        <Button
          type="button"
          size="sm"
          onClick={() => setUrlRange({ from: dateRange.from ?? '', to: dateRange.to ?? '' })}
        >
          Apply
        </Button>
      </>
    ) : undefined,
  )

  // Emails sent in the applied period, newest first (the export is sorted).
  const emailsInRange = useMemo(
    () => (emailImport?.emails ?? []).filter((email) => email.sentDate >= urlRange.from && email.sentDate <= urlRange.to),
    [emailImport, urlRange],
  )

  if (projectLoading) {
    return (
      <PageLoading />
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <p className="text-muted-foreground">Create a project on the Overview page to get started.</p>
      </main>
    )
  }

  const today = reportingToday()
  const exportedOn = emailImport ? emailImport.uploadedAt.slice(0, 10) : today
  const firstSent = emailImport?.emails.at(-1)?.sentDate ?? null
  const period = emailImport ? emailPeriod(emailImport.emails, urlRange, today, exportedOn, firstSent) : null
  const trend = emailImport ? emailTrend(emailImport.emails, urlRange, today, exportedOn) : null
  // Rates from fewer than MIN_RATE_DELIVERIES deliveries are left off the
  // chart (display only: the KPI figures are weighted by deliveries already).
  const guardedTrend = guardLowVolumeRates(trend?.points ?? [], ['openRate', 'clickRate'])
  const chartPoints = guardedTrend.points.map((point) => ({
    ...point,
    // Rates to one decimal, so the tooltip reads "32.4", not "32.388…".
    openRate: point.openRate == null ? null : Math.round(Number(point.openRate) * 10) / 10,
    clickRate: point.clickRate == null ? null : Math.round(Number(point.clickRate) * 10) / 10,
  }))
  const runsPastExport = (urlRange.to < today ? urlRange.to : today) > exportedOn

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <header>
        <p className="text-sm text-muted-foreground">
          Email sends, opens and clicks from your HubSpot email export, for the selected date range.
        </p>
      </header>

      {emailImport ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Data note:</span>
          <span>
            {rangeSoFar(urlRange)}. {comparisonNote(urlRange, period?.previous != null)}
            {runsPastExport ? ` Imported data runs to ${formatDate(exportedOn)} (last import).` : ''}
          </span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Email performance</CardTitle>
          <CardAction>
            <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleFileSelected} />
            <Button type="button" variant="outline" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
              {uploading ? 'Importing...' : 'Import HubSpot export'}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {loading ? (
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
          ) : !emailImport || !period ? (
            <p className="text-muted-foreground">
              No email data imported yet. In HubSpot, go to Marketing → Email, export the emails dashboard as CSV,
              and import it above.
            </p>
          ) : (
            <section className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4" aria-label="Email summary">
              <StatCard
                label="Emails sent"
                value={formatNumber(period.current.sent)}
                tone="neutral"
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.sent, period.previous?.sent ?? null, 'count', 'neutral')}
              />
              <StatCard
                label="Delivered"
                value={formatNumber(period.current.delivered)}
                tone="neutral"
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.delivered, period.previous?.delivered ?? null, 'count', 'upIsGood')}
              />
              <StatCard
                label="Open rate"
                value={formatRate(period.current.openRate)}
                helper="Weighted by deliveries"
                tone="neutral"
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.openRate, period.previous?.openRate ?? null, 'percent', 'upIsGood')}
              />
              <StatCard
                label="Click rate"
                value={formatRate(period.current.clickRate)}
                helper="Weighted by deliveries"
                tone="neutral"
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.clickRate, period.previous?.clickRate ?? null, 'percent', 'upIsGood')}
              />
            </section>
          )}
        </CardContent>
      </Card>

      {emailImport && trend && chartPoints.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Email trends</CardTitle>
            <CardDescription>
              {TREND_METRICS[trendMetric].tab}, by {trend.granularity}.
            </CardDescription>
            <CardAction>
              <Tabs value={trendMetric} onValueChange={(value) => setTrendMetric(value as TrendMetric)}>
                <TabsList aria-label="Metric">
                  {(Object.keys(TREND_METRICS) as TrendMetric[]).map((key) => (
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
              data={chartPoints}
              series={[{ key: trendMetric, label: TREND_METRICS[trendMetric].label, color: 'var(--chart-1)' }]}
              xKey="period"
              granularity={trend.granularity}
              type={trendMetric === 'delivered' ? 'bar' : 'line'}
              // Rates exist only in buckets with sends.
              sparse
              ariaLabel={`Email ${TREND_METRICS[trendMetric].tab.toLowerCase()} by ${trend.granularity}`}
            />
            {trendMetric !== 'delivered' && guardedTrend.excluded > 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {guardedTrend.excluded === 1 ? `1 ${trend.granularity} isn’t plotted` : `${guardedTrend.excluded} ${trend.granularity}s aren’t plotted`}: fewer
                than {MIN_RATE_DELIVERIES} emails delivered, too few for a reliable rate.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {emailImport ? (
        <Card>
          <CardHeader>
            <CardTitle>Emails sent</CardTitle>
            <CardDescription>Every email sent in this period, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            {emailsInRange.length > 0 ? (
              <EmailsTable emails={emailsInRange} />
            ) : (
              <p className="text-muted-foreground">No emails sent in this date range.</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </main>
  )
}
