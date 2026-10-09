'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleAlert, ImageOff } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import WebinarBarChart, { type WebinarBarPoint } from '../components/WebinarBarChart'
import { DateRangePicker, type DateRangeValue } from '../components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore'
import { useUrlDateRange } from '@/hooks/useUrlDateRange'
import { getWebinars, type Webinar, type WebinarsResponse } from '@/services/webinarsService'
import type { DateRange } from '@/services/metricsService'
import { compareMetric } from '@/lib/compare'
import { webinarPeriod, webinarsBetween, type WebinarTotals } from '@/lib/webinarStats'
import { format, parseISO } from 'date-fns'
import { formatDate } from '@/lib/formatDate'
import { comparisonNote, rangeSoFar, reportingToday, type MonthRange } from '@/lib/monthRange'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

const numberFormatter = new Intl.NumberFormat('en-US')
const decimalFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

function formatNumber(value: number | null) {
  return value == null ? '—' : numberFormatter.format(value)
}

function formatMinutes(value: number | null) {
  return value == null ? '—' : `${decimalFormatter.format(value)} min`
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

// The comparison charts show the latest webinars, whatever the date range.
const CHART_WEBINARS = 8

// "Oil Shocks and Moonshots | Mid-Year Market Update" → "Oil Shocks and Moonshots".
function shortTitle(title: string): string {
  return title.split('|')[0].trim()
}

// One chart point per webinar, oldest first; those inside the selected range
// are emphasised.
function chartPoints(
  webinars: Webinar[],
  range: MonthRange,
  value: (attendance: NonNullable<Webinar['attendance']>) => number | null,
): WebinarBarPoint[] {
  return webinars
    .slice(0, CHART_WEBINARS)
    .reverse()
    .map((w) => {
      const a = w.attendance
      return {
        key: `${w.date}-${w.title}`,
        title: shortTitle(w.title),
        dateLabel: format(parseISO(w.date), "MMM d ''yy"),
        value: a ? value(a) : null,
        inRange: w.date >= range.from && w.date <= range.to,
        details: a
          ? [
              ['Joins', formatNumber(a.joins)],
              ['Length', formatMinutes(a.durationMinutes)],
              ['Avg. watched', formatMinutes(a.uniqueAttendees > 0 ? a.totalMinutes / a.uniqueAttendees : null)],
            ]
          : [['Zoom data', 'Not available']],
      }
    })
}

// "1 webinar has no Zoom attendance", for under a figure that leaves some out.
function missingNote(totals: WebinarTotals): string | undefined {
  if (totals.missingAttendance === 0) return undefined
  return totals.missingAttendance === 1
    ? '1 webinar without Zoom data'
    : `${totals.missingAttendance} webinars without Zoom data`
}

// The website's cover image, or a placeholder for a webinar not on the website.
function WebinarCover({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed) {
    return (
      <div className="flex aspect-video w-full items-center justify-center bg-muted text-muted-foreground">
        <ImageOff className="size-5" aria-label="No cover image" />
      </div>
    )
  }
  return (
    // A remote image on Webflow's CDN; next/image would need its host configured.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="aspect-video w-full bg-muted object-cover" onError={() => setFailed(true)} />
  )
}

function WebinarFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

// One webinar: cover, title (opening the replay), date, description and its
// Zoom figures.
function WebinarCard({ webinar }: { webinar: Webinar }) {
  const attendance = webinar.attendance
  const title = webinar.pageUrl ? (
    <a href={webinar.pageUrl} target="_blank" rel="noreferrer" className="hover:underline">
      {webinar.title}
    </a>
  ) : (
    webinar.title
  )
  return (
    <Card size="sm" className="pt-0">
      <WebinarCover url={webinar.coverImageUrl} />
      <CardHeader>
        <CardDescription>{formatDate(webinar.date)}</CardDescription>
        <CardTitle className="leading-snug text-pretty group-data-[size=sm]/card:text-base">{title}</CardTitle>
        {webinar.description ? (
          <p className="line-clamp-2 text-xs text-muted-foreground" title={webinar.description}>
            {webinar.description}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="mt-auto">
        {attendance ? (
          <div className="flex flex-col gap-2">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <WebinarFigure label="Attendees" value={formatNumber(attendance.uniqueAttendees)} />
              <WebinarFigure label="Joins" value={formatNumber(attendance.joins)} />
              <WebinarFigure label="Length" value={formatMinutes(attendance.durationMinutes)} />
              <WebinarFigure
                label="Avg. watched"
                value={formatMinutes(attendance.uniqueAttendees > 0 ? attendance.totalMinutes / attendance.uniqueAttendees : null)}
              />
            </dl>
            {attendance.otherSessions > 0 ? (
              <p className="text-xs text-muted-foreground">
                {attendance.otherSessions === 1
                  ? '1 practice session not counted.'
                  : `${attendance.otherSessions} practice sessions not counted.`}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No Zoom attendance data.</p>
        )}
      </CardContent>
    </Card>
  )
}

// Webinars held in the period, newest first, 6 at a time.
function WebinarCards({ webinars }: { webinars: Webinar[] }) {
  const cards = useShowMore(webinars, 6)
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {cards.shown.map((webinar) => (
          <WebinarCard key={`${webinar.date}-${webinar.title}`} webinar={webinar} />
        ))}
      </div>
      <ShowMoreFooter {...cards} />
    </div>
  )
}

// Webinars from the website's Videos collection (title, cover, replay link)
// with Zoom attendance. Both are account-wide, so unlike the Email and
// Advertising pages this doesn't depend on the current project.
export default function WebinarsPage() {
  const { idToken } = useAuth()

  const { range: urlRange, setRange: setUrlRange } = useUrlDateRange()
  // The picker's dates. Apply, or a quick period, puts them in the URL.
  const [dateRange, setDateRange] = useState<DateRange>(urlRange)

  const [data, setData] = useState<WebinarsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // There are only a handful of webinars, so all of them are fetched once and
  // the selected range is picked out in the browser.
  const fetchWebinars = useCallback(async () => {
    if (!idToken) return
    setLoading(true)
    setErrorMessage(null)
    try {
      setData(await getWebinars(idToken))
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load webinars')
    } finally {
      setLoading(false)
    }
  }, [idToken])

  useEffect(() => {
    fetchWebinars()
  }, [fetchWebinars])

  // The picker follows the URL's range, so Back/Forward and moving between
  // pages keep the period.
  useEffect(() => {
    setDateRange(urlRange)
  }, [urlRange])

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
    'Webinars',
    <>
      <PeriodSelect from={dateRange.from ?? ''} to={dateRange.to ?? ''} onSelect={handlePeriodSelect} disabled={loading} />
      <DateRangePicker
        range={dateRangePickerValue}
        onRangeChange={(next) => setDateRange({ from: toDateInputValue(next.from), to: toDateInputValue(next.to) })}
      />
      <Button
        type="button"
        size="sm"
        disabled={loading}
        onClick={() => setUrlRange({ from: dateRange.from ?? '', to: dateRange.to ?? '' })}
      >
        Apply
      </Button>
    </>,
  )

  const webinarsInRange = useMemo(
    () => (data ? webinarsBetween(data.webinars, urlRange.from, urlRange.to) : []),
    [data, urlRange],
  )

  const today = reportingToday()
  const period = data ? webinarPeriod(data.webinars, urlRange, today) : null
  const attendancePoints = data ? chartPoints(data.webinars, urlRange, (a) => a.uniqueAttendees) : []
  const watchedPoints = data
    ? chartPoints(data.webinars, urlRange, (a) => (a.uniqueAttendees > 0 ? a.totalMinutes / a.uniqueAttendees : null))
    : []
  const latest = data?.webinars[0] ?? null
  // Attendance changes only when neither period is missing any.
  const attendanceComparable =
    period?.previous != null && period.current.missingAttendance === 0 && period.previous.missingAttendance === 0
  const previousAttendance = attendanceComparable ? period?.previous ?? null : null
  const currentNote = period ? missingNote(period.current) : undefined

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <header>
        <p className="text-sm text-muted-foreground">
          Webinars published on ducerewealth.com, with their Zoom attendance, for the selected date range.
        </p>
      </header>

      {data ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Data note:</span>
          <span>
            {rangeSoFar(urlRange)}. {comparisonNote(urlRange, period?.previous != null)}
            {period && period.current.missingAttendance > 0
              ? ' Zoom attendance is missing for webinars older than about six months or hosted on another Zoom account.'
              : ''}
          </span>
        </div>
      ) : null}

      {errorMessage ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to load webinars</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {data && data.notices.length > 0 ? (
        <Alert>
          <CircleAlert />
          <AlertTitle>Partial</AlertTitle>
          <AlertDescription>{data.notices.join(' ')}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Webinar performance</CardTitle>
          <CardDescription>
            Attendees are distinct people, so someone who drops out and rejoins counts once.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {loading ? (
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
          ) : !period ? (
            <p className="text-muted-foreground">Webinar data isn&apos;t available right now.</p>
          ) : (
            <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Webinar summary">
              <StatCard
                label="Webinars held"
                value={formatNumber(period.current.webinars)}
                tone="neutral"
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.webinars, period.previous?.webinars ?? null, 'count', 'neutral')}
              />
              <StatCard
                label="Attendees"
                value={formatNumber(period.current.attendees)}
                helper={currentNote ?? 'Across all webinars'}
                tone={currentNote ? 'warning' : 'neutral'}
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.attendees, previousAttendance?.attendees ?? null, 'count', 'upIsGood')}
              />
              <StatCard
                label="Avg. attendees"
                value={period.current.avgAttendees == null ? '—' : decimalFormatter.format(period.current.avgAttendees)}
                helper={currentNote ?? 'Per webinar'}
                tone={currentNote ? 'warning' : 'neutral'}
                comparedWith={period.comparedWith}
                change={compareMetric(period.current.avgAttendees, previousAttendance?.avgAttendees ?? null, 'ratio', 'upIsGood')}
              />
              <StatCard
                label="Avg. watched"
                value={formatMinutes(period.current.avgMinutesWatched)}
                helper={currentNote ?? 'Per attendee'}
                tone={currentNote ? 'warning' : 'neutral'}
                comparedWith={period.comparedWith}
                change={compareMetric(
                  period.current.avgMinutesWatched,
                  previousAttendance?.avgMinutesWatched ?? null,
                  'ratio',
                  'upIsGood',
                )}
              />
            </section>
          )}
        </CardContent>
      </Card>

      {data && data.webinars.length > 0 ? (
        <div className="grid gap-8 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Attendance by webinar</CardTitle>
              <CardDescription>Distinct attendees. Highlighted: webinars in this period.</CardDescription>
            </CardHeader>
            <CardContent>
              <WebinarBarChart
                points={attendancePoints}
                metricLabel="Attendees"
                formatValue={(value) => formatNumber(value)}
                ariaLabel="Distinct attendees per webinar"
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Minutes watched per attendee</CardTitle>
              <CardDescription>How long attendees stayed, on average. Highlighted: webinars in this period.</CardDescription>
            </CardHeader>
            <CardContent>
              <WebinarBarChart
                points={watchedPoints}
                metricLabel="Avg. watched"
                formatValue={(value) => String(Math.round(value))}
                unit="min"
                ariaLabel="Average minutes watched per attendee, per webinar"
              />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {data ? (
        <Card>
          <CardHeader>
            <CardTitle>Webinars held</CardTitle>
            <CardDescription>Every webinar in this period, newest first. Titles open the replay on the website.</CardDescription>
          </CardHeader>
          <CardContent>
            {webinarsInRange.length > 0 ? (
              <WebinarCards webinars={webinarsInRange} />
            ) : (
              <p className="text-muted-foreground">
                No webinars in this date range.
                {latest ? ` The most recent was "${latest.title}" on ${formatDate(latest.date)}.` : ''}
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </main>
  )
}
