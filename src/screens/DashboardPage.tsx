'use client'

import { useCallback, useEffect, useState } from 'react'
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
import { CircleAlert, ChevronDown } from 'lucide-react'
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
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { compareMetric } from '@/lib/compare'
import { monthRangeFromId, previousMonthRange } from '@/lib/monthRange'
import type { MetricChange, MetricPolarity, MetricUnit } from '@/lib/aiOverview/types'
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
const INVESTMENT_SERIES: TrendSeries[] = [{ key: 'investment', label: 'Investment', color: 'var(--chart-1)' }]
const CLIENT_SERIES: TrendSeries[] = [{ key: 'clientsWon', label: 'Became client', color: 'var(--chart-2)' }]

function againstPrevious(
  current: number | null,
  previous: number | null,
  unit: MetricUnit,
  polarity: MetricPolarity,
): MetricChange | null {
  return compareMetric(current, previous, unit, polarity)
}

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

function channelCount(
  snapshot: SourceSnapshot<WebsiteMetrics> | SourceSnapshot<SocialMetrics>,
  read: (data: WebsiteMetrics | SocialMetrics) => number,
): number | null {
  if (snapshot.status !== 'loaded' || !snapshot.data) return null
  return read(snapshot.data)
}

function ExecutiveSnapshot({
  overview,
  channelSnapshot,
  previousChannel,
}: {
  overview: Overview
  channelSnapshot: ChannelSnapshot
  previousChannel: ChannelSnapshot
}) {
  const { headline, previous } = overview
  const users = channelCount(channelSnapshot.website, (data) => (data as WebsiteMetrics).summary.activeUsers)
  const previousUsers = channelCount(previousChannel.website, (data) => (data as WebsiteMetrics).summary.activeUsers)
  const formsUnavailable =
    channelSnapshot.website.status === 'loaded'
      ? channelSnapshot.website.data?.contactForm.unavailableReason
      : channelSnapshot.website.status === 'unavailable'
        ? 'GA4 not connected'
        : null
  const forms =
    channelSnapshot.website.status === 'loaded' && !channelSnapshot.website.data?.contactForm.unavailableReason
      ? channelSnapshot.website.data?.contactForm.totalSubmissions ?? null
      : null
  const previousForms =
    previousChannel.website.status === 'loaded' && !previousChannel.website.data?.contactForm.unavailableReason
      ? previousChannel.website.data?.contactForm.totalSubmissions ?? null
      : null
  const social = channelCount(channelSnapshot.social, (data) => (data as SocialMetrics).summary.totalSocialContacts)
  const previousSocial = channelCount(previousChannel.social, (data) => (data as SocialMetrics).summary.totalSocialContacts)
  const perHundred = users != null && users > 0 && forms != null ? (forms / users) * 100 : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>This month</CardTitle>
        <CardDescription>
          {overview.period.label}, compared with the previous month. A cost that has not been entered stays blank.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Cost this month">
          <StatCard
            label="Investment"
            value={headline.investment == null ? '—' : formatCurrency(headline.investment)}
            helper={headline.investment == null ? 'Not entered' : 'All-in, including the agency fee'}
            suppressed={headline.investment == null}
            change={againstPrevious(headline.investment, previous.investment, 'usd', 'neutral')}
          />
          <StatCard
            label="Media spend"
            value={headline.mediaSpend == null ? '—' : formatCurrency(headline.mediaSpend)}
            helper={headline.mediaNote ?? 'Google Ads and LinkedIn Ads'}
            suppressed={headline.mediaSpend == null}
            change={againstPrevious(headline.mediaSpend, previous.mediaSpend, 'usd', 'neutral')}
          />
          <StatCard
            label="Cost per lead, all in"
            value={headline.costPerLead == null ? '—' : formatCurrency(headline.costPerLead)}
            helper={headline.investment == null ? 'Not entered' : headline.qualifiedLeads === 0 ? 'No qualified leads' : 'Investment divided by qualified leads'}
            suppressed={headline.costPerLead == null}
            change={againstPrevious(headline.costPerLead, previous.costPerLead, 'usd', 'downIsGood')}
          />
          <StatCard
            label="Cost per lead, media"
            value={headline.mediaCostPerLead == null ? '—' : formatCurrency(headline.mediaCostPerLead)}
            helper={headline.mediaSpend == null ? 'Not entered' : headline.qualifiedLeads === 0 ? 'No qualified leads' : 'Media spend divided by qualified leads'}
            suppressed={headline.mediaCostPerLead == null}
            change={againstPrevious(headline.mediaCostPerLead, previous.mediaCostPerLead, 'usd', 'downIsGood')}
          />
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="From visits to clients">
          <StatCard
            label="Website active users"
            value={users == null ? '—' : formatNumber(users)}
            helper={channelSnapshot.website.status === 'unavailable' ? 'GA4 not connected' : 'This month'}
            suppressed={channelSnapshot.website.status === 'unavailable'}
            change={againstPrevious(users, previousUsers, 'count', 'upIsGood')}
          />
          <StatCard
            label="Contact form submissions"
            value={forms == null ? '—' : formatNumber(forms)}
            helper={
              formsUnavailable
                ? formsUnavailable
                : perHundred == null
                  ? 'HubSpot form submissions'
                  : `${perHundred.toFixed(1)} per 100 active users, across GA4 and HubSpot`
            }
            suppressed={Boolean(formsUnavailable)}
            change={againstPrevious(forms, previousForms, 'count', 'upIsGood')}
          />
          <StatCard
            label="Qualified leads"
            value={formatNumber(headline.qualifiedLeads)}
            helper="Phone, email, and a city on the placeholder list"
            tone="positive"
            change={againstPrevious(headline.qualifiedLeads, previous.qualifiedLeads, 'count', 'upIsGood')}
          />
          <StatCard
            label="Became client"
            value={formatNumber(headline.becameClient)}
            helper={
              headline.qualifiedLeads > 0
                ? `${headline.becameClient} of ${headline.qualifiedLeads} qualified leads`
                : 'No qualified leads this month'
            }
            tone="positive"
            change={againstPrevious(headline.becameClient, previous.becameClient, 'count', 'upIsGood')}
          />
        </section>

        {social != null || channelSnapshot.social.status === 'unavailable' ? (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Social contacts">
            <StatCard
              label="Social contacts"
              value={social == null ? '—' : formatNumber(social)}
              helper={channelSnapshot.social.status === 'unavailable' ? 'HubSpot not connected' : 'HubSpot contacts from social'}
              suppressed={channelSnapshot.social.status === 'unavailable'}
              change={againstPrevious(social, previousSocial, 'count', 'upIsGood')}
            />
          </section>
        ) : null}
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
  const [previousChannel, setPreviousChannel] = useState<ChannelSnapshot>(emptyChannelSnapshot)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  const [investmentInput, setInvestmentInput] = useState('')
  const [linkedinInput, setLinkedinInput] = useState('')
  const [googleAdsInput, setGoogleAdsInput] = useState('')
  const [linkedinPaste, setLinkedinPaste] = useState('metric,value\nspend,0')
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
    setInvestmentInput(overview.inputs.investmentEntered && overview.inputs.investment != null ? String(overview.inputs.investment) : '')
    setLinkedinInput(overview.inputs.linkedinEntered && overview.inputs.linkedin != null ? String(overview.inputs.linkedin) : '')
    setGoogleAdsInput(overview.inputs.googleAdsEntered && overview.inputs.googleAdsManual != null ? String(overview.inputs.googleAdsManual) : '')
  }, [overview])

  useEffect(() => {
    if (!idToken || !currentProject || !overview) return

    let cancelled = false
    const range = monthRangeFromId(overview.period.id)
    const previousRange = previousMonthRange(range.from, range.to)
    setChannelSnapshot(emptyChannelSnapshot)
    setPreviousChannel(emptyChannelSnapshot)

    const settleWebsite = (result: PromiseSettledResult<Awaited<ReturnType<typeof getWebsiteMetrics>>>) =>
      result.status === 'fulfilled'
        ? { status: 'loaded' as const, data: result.value.metrics }
        : {
            status: 'unavailable' as const,
            data: null,
            message: result.reason instanceof Error ? result.reason.message : 'Website data unavailable',
          }
    const settleSocial = (result: PromiseSettledResult<Awaited<ReturnType<typeof getSocialMetrics>>>) =>
      result.status === 'fulfilled'
        ? { status: 'loaded' as const, data: result.value.metrics }
        : {
            status: 'unavailable' as const,
            data: null,
            message: result.reason instanceof Error ? result.reason.message : 'Social data unavailable',
          }

    Promise.allSettled([
      getWebsiteMetrics(idToken, currentProject.id, range),
      getSocialMetrics(idToken, currentProject.id, range),
      previousRange ? getWebsiteMetrics(idToken, currentProject.id, previousRange) : Promise.resolve(null),
      previousRange ? getSocialMetrics(idToken, currentProject.id, previousRange) : Promise.resolve(null),
    ]).then(([websiteResult, socialResult, previousWebsite, previousSocial]) => {
      if (cancelled) return
      setChannelSnapshot({ website: settleWebsite(websiteResult), social: settleSocial(socialResult) })
      setPreviousChannel({
        website:
          previousWebsite.status === 'fulfilled' && previousWebsite.value
            ? { status: 'loaded', data: previousWebsite.value.metrics }
            : { status: 'unavailable', data: null },
        social:
          previousSocial.status === 'fulfilled' && previousSocial.value
            ? { status: 'loaded', data: previousSocial.value.metrics }
            : { status: 'unavailable', data: null },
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
          <Badge variant={overview.inputs.investmentEntered ? 'secondary' : 'outline'}>
            {overview.inputs.investmentEntered ? 'Investment: entered' : 'Investment: not entered'}
          </Badge>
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

  function num(value: string): number | null {
    const n = parseFloat(value.replace(/[$,]/g, '').trim())
    return Number.isFinite(n) && n >= 0 ? n : null
  }

  function storedAmount(entered: boolean, amount: number | null) {
    return entered && amount != null ? String(amount) : ''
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
          What this month cost, and which of its leads became clients. Compared with the month before.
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

          <ExecutiveSnapshot overview={overview} channelSnapshot={channelSnapshot} previousChannel={previousChannel} />

          <Card>
            <CardHeader>
              <CardTitle>Since tracking began</CardTitle>
              <CardDescription>
                Clients marked Became client, and the cost of the months that have been entered.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <StatCard label="Clients won" value={formatNumber(overview.toDate.clientsWon)} tone="positive" />
                <StatCard
                  label="Cost per client won"
                  value={overview.toDate.costPerClient == null ? '—' : formatCurrency(overview.toDate.costPerClient)}
                  helper={
                    overview.toDate.clientsWon === 0
                      ? 'No client marked yet'
                      : overview.toDate.investment == null
                        ? 'No month has a cost entered'
                        : overview.toDate.monthsMissing > 0
                          ? `${overview.toDate.monthsMissing} ${overview.toDate.monthsMissing === 1 ? 'month has' : 'months have'} no cost entered, and ${overview.toDate.monthsMissing === 1 ? 'is' : 'are'} left out`
                          : `${formatCurrency(overview.toDate.investment)} entered across ${overview.toDate.monthsEntered} ${overview.toDate.monthsEntered === 1 ? 'month' : 'months'}`
                  }
                  suppressed={overview.toDate.costPerClient == null}
                />
              </div>
              <div className="grid gap-4 border-t pt-4 md:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="font-medium">Investment by month</h3>
                  <GrowthChart
                    data={overview.trend}
                    series={INVESTMENT_SERIES}
                    ariaLabel="Investment by month. Months without an entered cost are left blank."
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="font-medium">Clients won by month</h3>
                  <GrowthChart
                    data={overview.trend.map((point) => ({ month: point.month, clientsWon: point.clientsWon }))}
                    series={CLIENT_SERIES}
                    ariaLabel="Leads marked became client, by the month they were marked"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cost of {overview.period.label}</CardTitle>
              <CardDescription>
                The all-in amount Ducere paid, plus any media figure that is not coming from a live source.
              </CardDescription>
            </CardHeader>

            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="overview-investment">Total investment</FieldLabel>
                <Input
                  id="overview-investment"
                  inputMode="decimal"
                  disabled={overview.period.locked}
                  value={investmentInput}
                  placeholder="Not entered"
                  onChange={(event) => setInvestmentInput(event.target.value)}
                  onBlur={() => {
                    if (!investmentInput.trim()) {
                      setInvestmentInput(storedAmount(overview.inputs.investmentEntered, overview.inputs.investment))
                      return
                    }
                    const amount = num(investmentInput)
                    if (amount == null) return
                    if (overview.inputs.investmentEntered && overview.inputs.investment === amount) return
                    saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { investment: amount }))
                  }}
                />
                <FieldDescription>Agency fee plus all media.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="overview-linkedin-spend">LinkedIn Ads spend</FieldLabel>
                <Input
                  id="overview-linkedin-spend"
                  inputMode="decimal"
                  disabled={overview.period.locked}
                  value={linkedinInput}
                  placeholder="Not entered"
                  onChange={(event) => setLinkedinInput(event.target.value)}
                  onBlur={() => {
                    if (!linkedinInput.trim()) {
                      setLinkedinInput(storedAmount(overview.inputs.linkedinEntered, overview.inputs.linkedin))
                      return
                    }
                    const amount = num(linkedinInput)
                    if (amount == null) return
                    if (overview.inputs.linkedinEntered && overview.inputs.linkedin === amount) return
                    saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { mediaSpend: { linkedin: amount } }))
                  }}
                />
                <FieldDescription>No LinkedIn API yet. Enter 0 if there was no spend.</FieldDescription>
              </Field>
              {overview.inputs.googleAdsFromBigQuery == null ? (
                <Field>
                  <FieldLabel htmlFor="overview-google-ads">Google Ads spend</FieldLabel>
                  <Input
                    id="overview-google-ads"
                    inputMode="decimal"
                    disabled={overview.period.locked}
                    value={googleAdsInput}
                    placeholder="Not entered"
                    onChange={(event) => setGoogleAdsInput(event.target.value)}
                    onBlur={() => {
                      if (!googleAdsInput.trim()) {
                        setGoogleAdsInput(storedAmount(overview.inputs.googleAdsEntered, overview.inputs.googleAdsManual))
                        return
                      }
                      const amount = num(googleAdsInput)
                      if (amount == null) return
                      if (overview.inputs.googleAdsEntered && overview.inputs.googleAdsManual === amount) return
                      saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { mediaSpend: { googleAds: amount } }))
                    }}
                  />
                  <FieldDescription>BigQuery isn&apos;t providing this month, so enter it by hand.</FieldDescription>
                </Field>
              ) : (
                <Field>
                  <FieldLabel>Google Ads spend</FieldLabel>
                  <div className="flex h-8 items-center gap-2">
                    <span className="font-medium tabular-nums">{formatCurrency(overview.inputs.googleAdsFromBigQuery)}</span>
                    <Badge variant="secondary">From BigQuery</Badge>
                  </div>
                  <FieldDescription>Read automatically for this month.</FieldDescription>
                </Field>
              )}
              <Collapsible className="sm:col-span-2 lg:col-span-3">
                <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group w-fit" disabled={overview.period.locked} />}>
                  Paste from a LinkedIn Ads export
                  <ChevronDown data-icon="inline-end" className="transition-transform group-data-[panel-open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 flex flex-col gap-2">
                  <Textarea
                    aria-label="LinkedIn Ads export"
                    spellCheck={false}
                    value={linkedinPaste}
                    onChange={(event) => setLinkedinPaste(event.target.value)}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-fit"
                    disabled={overview.period.locked}
                    onClick={() => {
                      const spendLine = linkedinPaste
                        .split(/\r?\n/)
                        .map((line) => line.split(','))
                        .find(([key]) => key?.trim().toLowerCase() === 'spend')
                      if (!spendLine) {
                        toast.error('No "spend" row found. Expected columns: metric, value.')
                        return
                      }
                      const amount = num(spendLine[1] || '')
                      if (amount == null) {
                        toast.error('The spend value is not a number.')
                        return
                      }
                      setLinkedinInput(String(amount))
                      saveField(() => updatePeriod(idToken!, currentProject.id, overview.period.id, { mediaSpend: { linkedin: amount } }))
                    }}
                  >
                    Use the spend from this export
                  </Button>
                </CollapsibleContent>
              </Collapsible>
            </CardContent>

            <CardFooter className="flex-wrap gap-3 text-muted-foreground">
              {overview.period.status === 'open' ? (
                <>
                  <span>
                    {overview.inputs.investmentEntered
                      ? 'Closing locks the cost entered for this month. Lead outcomes stay editable. Website, social, and ads figures stay live.'
                      : 'Enter the all-in cost before closing this month.'}
                  </span>
                  <AlertDialog
                    open={confirming === 'close'}
                    onOpenChange={(open) => setConfirming(open ? 'close' : null)}
                  >
                    <AlertDialogTrigger render={<Button className="ml-auto" disabled={!overview.inputs.investmentEntered} />}>
                      Close {overview.period.label}
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Close {overview.period.label}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Closing locks the investment and media figures entered for this month. It can be restated
                          later, and every restatement is recorded. Lead outcomes stay editable.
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
                  <span>{overview.period.label} is closed, so the cost figures are read only. Lead outcomes can still be marked.</span>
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


        </>
      ) : null}
    </main>
  )
}
