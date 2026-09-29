'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import StatCard from '../components/StatCard'
import GrowthChart, { type TrendSeries } from '../components/GrowthChart'
import { AiOverviewSection } from '@/components/overview/AiOverviewSection'
import {
  getOverview,
  updatePeriod,
  closePeriod,
  unlockPeriod,
  restatePeriod,
  setLeadOutcome,
  type Overview,
} from '../services/overviewService'
import {
  getSocialMetrics,
  getWebsiteMetrics,
  type SocialMetrics,
  type WebsiteMetrics,
} from '../services/metricsService'
import { CircleAlert, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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

type PageStatus = 'loading' | 'loaded' | 'error'
type SourceSnapshot<T> = { status: 'loading' | 'loaded' | 'unavailable'; data: T | null; message?: string }
type ChannelSnapshot = {
  website: SourceSnapshot<WebsiteMetrics>
  social: SourceSnapshot<SocialMetrics>
}

const OUTCOMES = ['Not yet marked', 'In conversation', 'Became client', 'Not a fit', 'No response']
const OUTCOME_ITEMS = OUTCOMES.map((o) => ({ label: o, value: o }))

// Fixed categorical order, validated as a colorblind-safe pair via the
// dataviz skill's script before use here (same tokens as GrowthChart's
// other usages — see WebsitePage.tsx for why a 3rd series here would need
// --chart-4, not --chart-3).
const TREND_SERIES: TrendSeries[] = [
  { key: 'investment', label: 'Invested to date', color: 'var(--chart-1)' },
  { key: 'revenueYear1', label: 'Revenue to date (modelled)', color: 'var(--chart-2)' },
]

const numberFormatter = new Intl.NumberFormat('en-US')
const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

function formatNumber(value: number) {
  return numberFormatter.format(value)
}
function formatCurrency(value: number) {
  return currencyFormatter.format(value)
}
function formatOrDash(value: number | null, formatter: (value: number) => string) {
  return value === null ? '—' : formatter(value)
}
function formatCompact(value: number) {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}
function periodRange(periodId: string) {
  const [year, month] = periodId.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { from: `${periodId}-01`, to: `${periodId}-${String(lastDay).padStart(2, '0')}` }
}

const emptyChannelSnapshot: ChannelSnapshot = {
  website: { status: 'loading', data: null },
  social: { status: 'loading', data: null },
}

function OverviewSkeleton() {
  return (
    <>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Loading overview">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index} size="sm">
            <CardHeader>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-7 w-16" />
            </CardHeader>
          </Card>
        ))}
      </section>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-4 w-full" />
          ))}
        </CardContent>
      </Card>
    </>
  )
}

function SourceBadge({ snapshot, label }: { snapshot: SourceSnapshot<unknown>; label: string }) {
  if (snapshot.status === 'loading') {
    return <Badge variant="secondary">{label}: loading</Badge>
  }
  if (snapshot.status === 'loaded') {
    return <Badge variant="default">{label}: live</Badge>
  }
  return <Badge variant="outline">{label}: unavailable</Badge>
}

function ExecutiveSnapshot({
  overview,
  channelSnapshot,
}: {
  overview: Overview
  channelSnapshot: ChannelSnapshot
}) {
  const totalReach =
    overview.reach.rickLinkedInReach + overview.reach.zaneLinkedInReach
  const websiteActiveUsers =
    channelSnapshot.website.status === 'loaded'
      ? channelSnapshot.website.data?.summary.activeUsers ?? 0
      : null
  const socialContacts =
    channelSnapshot.social.status === 'loaded'
      ? channelSnapshot.social.data?.summary.totalSocialContacts ?? 0
      : null
  const contactFormSubmissions =
    channelSnapshot.website.status === 'loaded'
      ? channelSnapshot.website.data?.contactForm.totalSubmissions ?? null
      : null
  const contactFormUnavailable = channelSnapshot.website.status === 'loaded'
    ? channelSnapshot.website.data?.contactForm.unavailableReason
    : channelSnapshot.website.status === 'unavailable'
      ? 'GA4 not connected'
      : null
  const becameClients = overview.leads.filter((lead) => lead.outcome === 'Became client').length

  return (
    <Card>
      <CardHeader>
        <CardTitle>Executive snapshot</CardTitle>
        <CardDescription>
          Current-period performance using live GA4, live HubSpot, manual reach inputs, and modelled return.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Spend and leads">
          <StatCard
            label="Investment this month"
            value={formatCurrency(overview.investment)}
            helper={overview.period.status === 'open' ? 'All-in, current open period' : 'All-in, closed period'}
            tone="neutral"
          />
          <StatCard
            label="Media spend this month"
            value={formatCurrency(overview.mediaSpend)}
            helper={overview.googleAdsSpendSource === 'bigquery' ? 'Google Ads from BigQuery + LinkedIn' : 'Entered by hand'}
            tone="neutral"
          />
          <StatCard
            label="Qualified leads"
            value={formatNumber(overview.leads.length)}
            helper={`${formatNumber(becameClients)} marked became client`}
            tone="positive"
          />
          <StatCard
            label="Cost per lead, all in"
            value={formatOrDash(overview.costPerLead, formatCurrency)}
            helper={`Media only: ${formatOrDash(overview.mediaCostPerLead, formatCurrency)}`}
            tone="neutral"
          />
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Return and budget">
          <StatCard
            label="Modelled year-one return"
            value={overview.return.returnMultipleYear1 === null ? '—' : `${overview.return.returnMultipleYear1.toFixed(2)}x`}
            helper={`${formatCurrency(overview.return.revenueYear1)} projected revenue`}
            tone="neutral"
          />
          <StatCard
            label="Modelled payback"
            value={overview.return.paybackMonths === null ? 'Not yet' : `${overview.return.paybackMonths} months`}
            helper={`${formatNumber(overview.return.households)} households in model`}
            tone="neutral"
          />
          <StatCard
            label="Budget drift"
            value={overview.mediaDriftGap === null ? 'On track' : formatCurrency(Math.abs(overview.mediaDriftGap))}
            helper={overview.mediaDriftGap === null ? 'Within threshold' : overview.mediaDriftGap > 0 ? 'Above budget' : 'Below budget'}
            tone={overview.mediaDriftGap === null ? 'neutral' : 'warning'}
          />
          <StatCard
            label="Manual LinkedIn reach"
            value={formatCompact(totalReach)}
            helper={`${formatNumber(overview.reach.articlesPublished)} articles published`}
            tone="neutral"
          />
        </section>

        <section className="grid gap-4 sm:grid-cols-3" aria-label="Channel activity">
          <StatCard
            label="Website active users"
            value={websiteActiveUsers === null ? '—' : formatNumber(websiteActiveUsers)}
            helper={channelSnapshot.website.status === 'unavailable' ? 'GA4 not connected' : 'Current period'}
            tone="neutral"
            suppressed={channelSnapshot.website.status === 'unavailable'}
          />
          <StatCard
            label="Social contacts"
            value={socialContacts === null ? '—' : formatNumber(socialContacts)}
            helper={channelSnapshot.social.status === 'unavailable' ? 'HubSpot not connected' : 'Current period'}
            tone="neutral"
            suppressed={channelSnapshot.social.status === 'unavailable'}
          />
          <StatCard
            label="Contact form submissions"
            value={contactFormSubmissions === null ? '—' : formatNumber(contactFormSubmissions)}
            helper={contactFormUnavailable || 'HubSpot form submissions'}
            tone="neutral"
            suppressed={Boolean(contactFormUnavailable)}
          />
        </section>
      </CardContent>
    </Card>
  )
}

export default function DashboardPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [status, setStatus] = useState<PageStatus>('loading')
  const [overview, setOverview] = useState<Overview | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | undefined>(undefined)
  const [channelSnapshot, setChannelSnapshot] = useState<ChannelSnapshot>(emptyChannelSnapshot)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  // Local edit buffers for the inputs still on this page (reach), re-seeded
  // from `overview` whenever the viewed period changes — kept separate from
  // `overview` itself so typing doesn't refetch on every keystroke. Spend,
  // assumptions and commentary are edited on the Advertising page.
  const [rickReachInput, setRickReachInput] = useState('')
  const [zaneReachInput, setZaneReachInput] = useState('')
  const [articlesInput, setArticlesInput] = useState('')
  const [restateReason, setRestateReason] = useState('')
  // Which period-lock confirmation dialog is open, if any.
  const [confirming, setConfirming] = useState<'close' | 'unlock' | null>(null)

  const fetchOverview = useCallback(
    async (periodId?: string) => {
      if (!idToken || !currentProject) return
      setStatus('loading')
      setErrorMessage(null)
      try {
        const data = await getOverview(idToken, currentProject.id, periodId)
        setOverview(data)
        setSelectedPeriodId(data.period.id)
        setStatus('loaded')
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load overview')
        setStatus('error')
      }
    },
    [idToken, currentProject],
  )

  useEffect(() => {
    fetchOverview()
  }, [fetchOverview])

  // Re-seed local edit buffers whenever a fresh `overview` lands (period
  // switch, or after any save that refetches).
  useEffect(() => {
    if (!overview) return
    setRickReachInput(String(overview.reach.rickLinkedInReach))
    setZaneReachInput(String(overview.reach.zaneLinkedInReach))
    setArticlesInput(String(overview.reach.articlesPublished))
  }, [overview])

  useEffect(() => {
    if (!idToken || !currentProject || !overview) return

    let cancelled = false
    const range = periodRange(overview.period.id)
    setChannelSnapshot(emptyChannelSnapshot)

    Promise.allSettled([
      getWebsiteMetrics(idToken, currentProject.id, range),
      getSocialMetrics(idToken, currentProject.id, range),
    ]).then(([websiteResult, socialResult]) => {
      if (cancelled) return

      setChannelSnapshot({
        website:
          websiteResult.status === 'fulfilled'
            ? { status: 'loaded', data: websiteResult.value.metrics }
            : {
                status: 'unavailable',
                data: null,
                message: websiteResult.reason instanceof Error ? websiteResult.reason.message : 'Website data unavailable',
              },
        social:
          socialResult.status === 'fulfilled'
            ? { status: 'loaded', data: socialResult.value.metrics }
            : {
                status: 'unavailable',
                data: null,
                message: socialResult.reason instanceof Error ? socialResult.reason.message : 'Social data unavailable',
              },
      })
    })

    return () => {
      cancelled = true
    }
  }, [idToken, currentProject, overview])

  usePageHeader(
    'Overview',
    overview ? (
      <>
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5" aria-label="Data source status">
          <SourceBadge snapshot={channelSnapshot.website} label="GA4" />
          <SourceBadge snapshot={channelSnapshot.social} label="HubSpot" />
          <Badge variant="secondary">LinkedIn reach: manual</Badge>
          <Badge variant="secondary">Return: modelled</Badge>
        </div>
        <Select
          items={overview.periods.map((p) => ({ label: p.label, value: p.id }))}
          value={selectedPeriodId ?? null}
          onValueChange={(value) => {
            if (value) fetchOverview(value)
          }}
        >
          <SelectTrigger className="min-w-40" aria-label="Reporting period">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {overview.periods.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </>
    ) : undefined,
  )

  async function handleCreateProject(event: React.FormEvent) {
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

  async function saveField(action: () => Promise<unknown>) {
    if (!idToken || !currentProject || !overview) return
    try {
      await action()
      await fetchOverview(overview.period.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save')
    }
  }

  function num(value: string): number {
    const n = parseFloat(value.replace(/[^0-9.-]/g, ''))
    return Number.isFinite(n) ? n : 0
  }

  if (projectLoading) {
    return (
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <Spinner />
      </main>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Create a project to get started</CardTitle>
            <CardDescription>
              Marketing performance is tracked per project. Create your first project below.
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
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <p className="text-sm text-muted-foreground">
          Marketing performance for the selected month. This is a modelled figure built from
          outcomes marked below, not measured revenue.
        </p>
      </header>

      {status === 'loading' ? <OverviewSkeleton /> : null}

      {status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to load overview</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {status === 'loaded' && overview ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant={overview.period.status === 'open' ? 'default' : 'secondary'}>
              {overview.period.status === 'open' ? 'live, not closed' : `closed ${overview.period.closedAt}`}
            </Badge>
            {overview.period.restated ? <Badge variant="outline">restated</Badge> : null}
            {overview.period.restated && overview.period.restateReason ? (
              <span>
                Restated {overview.period.restatedAt} by {overview.period.restatedBy}: {overview.period.restateReason}
              </span>
            ) : null}
          </div>

          {idToken ? (
            <AiOverviewSection
              idToken={idToken}
              projectId={currentProject.id}
              year={Number(overview.period.id.slice(0, 4))}
            />
          ) : null}

          <ExecutiveSnapshot overview={overview} channelSnapshot={channelSnapshot} />

          {/* Investment and output */}
          <Card>
            <CardHeader>
              <CardTitle>Investment and output</CardTitle>
              <CardDescription>Spend for the month is entered on the Advertising page.</CardDescription>
              <CardAction>
                <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/ads#monthly-inputs" />}>
                  Edit monthly inputs
                </Button>
              </CardAction>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <p className="max-w-2xl text-lg leading-snug">
                In {overview.period.label.split(' ')[0]}, <b>{formatCurrency(overview.investment)}</b> in total
                (<b>{formatCurrency(overview.mediaSpend)}</b> of it media) produced <b>{overview.leads.length}</b>{' '}
                qualified lead{overview.leads.length === 1 ? '' : 's'}
                {overview.leads.length > 0
                  ? `, at ${formatCurrency(overview.investment / overview.leads.length)} each all in.`
                  : '.'}
              </p>

              {overview.mediaDriftGap !== null ? (
                <Alert>
                  <TriangleAlert />
                  <AlertDescription>
                    Media is running {formatCurrency(Math.abs(overview.mediaDriftGap))}{' '}
                    {overview.mediaDriftGap > 0 ? 'above' : 'below'} the budget for this month (investment minus the
                    agreed agency fee). Reconcile before the period closes.
                  </AlertDescription>
                </Alert>
              ) : null}
            </CardContent>
          </Card>

          {/* Return block */}
          <Card>
            <CardHeader>
              <CardTitle>Return</CardTitle>
              <CardDescription>Based on the outcomes marked below</CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Invested to date" value={formatCurrency(overview.return.invested)} tone="neutral" />
                <StatCard
                  label="Revenue in year one"
                  value={formatCurrency(overview.return.revenueYear1)}
                  helper={`Over ${overview.assumptions.tenureYears} years: ${formatCurrency(overview.return.revenueOverTenure)}`}
                  tone="neutral"
                />
                <StatCard
                  label="Return in year one"
                  value={overview.return.returnMultipleYear1 === null ? '—' : `${overview.return.returnMultipleYear1.toFixed(2)}x`}
                  helper={
                    overview.return.returnMultipleTenure === null
                      ? undefined
                      : `Over ${overview.assumptions.tenureYears} years: ${overview.return.returnMultipleTenure.toFixed(1)}x`
                  }
                  tone="positive"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Payback after" value={overview.return.paybackMonths === null ? 'not yet' : `${overview.return.paybackMonths} months`} tone="neutral" />
                <StatCard label="Cost per household acquired" value={formatOrDash(overview.return.costPerHousehold, formatCurrency)} tone="neutral" />
                <StatCard label="Households acquired" value={formatNumber(overview.return.households)} tone="neutral" />
              </div>

              <div className="flex flex-col gap-2 border-t pt-4">
                <h3 className="font-medium">
                  Invested vs. revenue, last {overview.trend.length} months
                </h3>
                <GrowthChart
                  data={overview.trend.map((point) => ({
                    month: point.month,
                    investment: point.investment,
                    revenueYear1: point.revenueYear1,
                  }))}
                  series={TREND_SERIES}
                  ariaLabel="Cumulative investment vs. modelled revenue by month"
                />
              </div>

              <p className="border-t pt-4 text-muted-foreground">
                Assumptions for {overview.period.label}: average new household{' '}
                {formatCurrency(overview.assumptions.avgHouseholdAum)}, advisory fee {overview.assumptions.feePct}%,
                tenure {overview.assumptions.tenureYears} years, {formatNumber(overview.assumptions.priorClients)}{' '}
                households before tracking began.{' '}
                <Link href="/ads#monthly-inputs" className="text-primary underline-offset-4 hover:underline">
                  Edit on Advertising
                </Link>
              </p>

              <p className="text-muted-foreground">
                Grayjoy cannot see who becomes a client, so this is built from the outcomes marked below, using the
                assumptions saved against {overview.period.label}. Return over tenure is a projection, not booked
                revenue.
              </p>
            </CardContent>

            <CardFooter className="flex-wrap gap-3 text-muted-foreground">
              {overview.period.status === 'open' ? (
                <>
                  <span>This month is still open. Closing it freezes every figure above and below.</span>
                  <AlertDialog
                    open={confirming === 'close'}
                    onOpenChange={(open) => setConfirming(open ? 'close' : null)}
                  >
                    <AlertDialogTrigger render={<Button className="ml-auto" />}>
                      Close {overview.period.label}
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Close {overview.period.label}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Closing freezes every figure for the month. It can be restated later, but every
                          restatement is recorded.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => {
                            setConfirming(null)
                            saveField(() => closePeriod(idToken!, currentProject.id, overview.period.id))
                          }}
                        >
                          Close {overview.period.label}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              ) : overview.period.unlocked ? (
                <>
                  <span>Restating a closed month. Give a reason, then save.</span>
                  <Input
                    value={restateReason}
                    onChange={(e) => setRestateReason(e.target.value)}
                    placeholder="Google Ads backfilled conversions"
                    aria-label="Restatement reason"
                    className="min-w-48 flex-1"
                  />
                  <Button
                    disabled={!restateReason.trim()}
                    onClick={() =>
                      saveField(async () => {
                        await restatePeriod(idToken!, currentProject.id, overview.period.id, restateReason)
                        setRestateReason('')
                      })
                    }
                  >
                    Save restatement
                  </Button>
                </>
              ) : (
                <>
                  <span>{overview.period.label} is closed, so these figures are read only.</span>
                  <AlertDialog
                    open={confirming === 'unlock'}
                    onOpenChange={(open) => setConfirming(open ? 'unlock' : null)}
                  >
                    <AlertDialogTrigger render={<Button className="ml-auto" />}>
                      Restate this month
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Restate {overview.period.label}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This reopens a closed month for editing. You will need to record a reason for the
                          restatement before saving it.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => {
                            setConfirming(null)
                            saveField(() => unlockPeriod(idToken!, currentProject.id, overview.period.id))
                          }}
                        >
                          Restate this month
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}
            </CardFooter>
          </Card>

          {/* Leads delivered */}
          <Card>
            <CardHeader>
              <CardTitle>Leads delivered in {overview.period.label}</CardTitle>
              <CardDescription>
                Counted as qualified when a lead is within Orange County or Clark County with complete phone and
                email — placeholder bar pending Rick&apos;s written sign-off; asset band isn&apos;t filterable yet
                (no HubSpot field captures it).
                {overview.rejectedCount > 0 ? ` ${overview.rejectedCount} inquiries fell below the bar and aren't counted.` : ''}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {overview.leads.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Lead</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>City</TableHead>
                      <TableHead>Outcome</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.leads.map((lead) => (
                      <TableRow key={lead.id} className={lead.outcome === 'Became client' ? 'bg-accent/40' : ''}>
                        <TableCell className="font-medium">{lead.name}</TableCell>
                        <TableCell>{lead.createdAt ? new Date(lead.createdAt).toLocaleDateString() : '—'}</TableCell>
                        <TableCell>{lead.source || '—'}</TableCell>
                        <TableCell>{lead.city || '—'}</TableCell>
                        <TableCell>
                          <Select
                            items={OUTCOME_ITEMS}
                            value={lead.outcome}
                            disabled={overview.period.locked}
                            onValueChange={(value) => {
                              if (!value) return
                              saveField(() =>
                                setLeadOutcome(idToken!, currentProject.id, lead.id, value),
                              )
                            }}
                          >
                            <SelectTrigger aria-label={`Outcome for ${lead.name}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {OUTCOMES.map((o) => (
                                <SelectItem key={o} value={o}>
                                  {o}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-muted-foreground">No qualified leads in this date range.</p>
              )}
            </CardContent>
          </Card>

          {/* Reach */}
          <Card>
            <CardHeader>
              <CardTitle>Reach</CardTitle>
              <CardDescription>
                The closest measure of people looking Ducere up after a referral or a conversation — no API exists
                for personal LinkedIn profile analytics, so these are entered by hand.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="overview-rick-reach">Rick Keller, LinkedIn reach</FieldLabel>
                <Input id="overview-rick-reach" type="text" inputMode="numeric" disabled={overview.period.locked} value={rickReachInput}
                  onChange={(e) => setRickReachInput(e.target.value)}
                  onBlur={() => saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { reach: { ...overview.reach, rickLinkedInReach: num(rickReachInput) } }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="overview-zane-reach">Zane Keller, LinkedIn reach</FieldLabel>
                <Input id="overview-zane-reach" type="text" inputMode="numeric" disabled={overview.period.locked} value={zaneReachInput}
                  onChange={(e) => setZaneReachInput(e.target.value)}
                  onBlur={() => saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { reach: { ...overview.reach, zaneLinkedInReach: num(zaneReachInput) } }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="overview-articles">Articles published to date</FieldLabel>
                <Input id="overview-articles" type="text" inputMode="numeric" disabled={overview.period.locked} value={articlesInput}
                  onChange={(e) => setArticlesInput(e.target.value)}
                  onBlur={() => saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { reach: { ...overview.reach, articlesPublished: num(articlesInput) } }))} />
              </Field>
            </CardContent>
          </Card>

          {/* Commentary — written on the Advertising page */}
          <footer className="grid gap-4 border-t pt-4 md:grid-cols-3">
            {([
              ['What changed', overview.commentary.changed],
              ['What we are doing next', overview.commentary.next],
              ['What we need from you', overview.commentary.need],
            ] as const).map(([title, value]) => (
              <div key={title} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
                <p className="text-sm whitespace-pre-line">{value || 'Nothing recorded.'}</p>
              </div>
            ))}
          </footer>
        </>
      ) : null}
    </main>
  )
}
