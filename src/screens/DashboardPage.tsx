'use client'

import { StatusPill } from '@/components/StatusPill'
import { formatDate } from '@/lib/formatDate'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateMonthData, useOverview, usePeriodFunnelQuery } from '@/hooks/useApiQueries'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import { AiOverviewSection } from '@/components/overview/AiOverviewSection'
import { ReviewLeadsDialog, type ReviewKind } from '@/components/overview/ReviewLeadsDialog'
import {
  CloseChecklist,
  FromLeadToClient,
  FunnelDefinitions,
  FunnelError,
  FunnelSkeleton,
  LeadsByMonth,
  PeriodTotals,
  WhatItCost,
} from '@/components/overview/LeadFunnel'
import {
  defaultPeriod,
  isValidPeriod,
  LAST_12_MONTHS,
  PERIOD_KINDS,
  periodOptions,
  type OverviewPeriod,
  type PeriodKind,
} from '@/lib/overviewPeriods'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  updatePeriod,
  closePeriod,
  unlockPeriod,
  restatePeriod,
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { monthRangeFromId, reportingToday } from '@/lib/monthRange'
import { Spinner } from '@/components/ui/spinner'
import { Skeleton } from '@/components/ui/skeleton'

type SourceSnapshot<T> = { status: 'loading' | 'loaded' | 'unavailable'; data: T | null; message?: string }
type ChannelSnapshot = {
  website: SourceSnapshot<WebsiteMetrics>
  social: SourceSnapshot<SocialMetrics>
}

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

function formatCurrency(value: number) {
  return currencyFormatter.format(value)
}

const PERIOD_INTROS: Record<PeriodKind, string> = {
  month: 'What the month cost, and which of its leads became clients. Compared with the month before.',
  quarter: 'The quarter at a glance, its leads and cost, and every metric quarter by quarter this year.',
  year: 'The last 12 months or a calendar year: totals, leads by month, and every metric quarter by quarter.',
  all: 'Everything since the first lead in HubSpot (September 2025).',
}

const emptyChannelSnapshot: ChannelSnapshot = {
  website: { status: 'loading', data: null },
  social: { status: 'loading', data: null },
}

function OverviewSkeleton() {
  return (
    <>
      <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Loading overview">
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
    return <StatusPill>{label}: loading</StatusPill>
  }
  if (snapshot.status === 'loaded') {
    return (
      <StatusPill tone="positive" dot>
        {label}: live
      </StatusPill>
    )
  }
  return (
    <StatusPill tone="caution" dot>
      {label}: unavailable
    </StatusPill>
  )
}

export default function DashboardPage() {
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading, createProject } = useProject()

  const [channelSnapshot, setChannelSnapshot] = useState<ChannelSnapshot>(emptyChannelSnapshot)

  const [newProjectName, setNewProjectName] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)

  const [investmentInput, setInvestmentInput] = useState('')
  const [linkedinInput, setLinkedinInput] = useState('')
  const [googleAdsInput, setGoogleAdsInput] = useState('')
  const [linkedinPaste, setLinkedinPaste] = useState('metric,value\nspend,0')
  const [restateReason, setRestateReason] = useState('')
  // Which period-lock confirmation dialog is open, if any.
  const [confirming, setConfirming] = useState<'close' | 'unlock' | null>(null)
  const [closing, setClosing] = useState(false)
  // The Enter costs panel: opened from the close checklist, as well as by hand.
  const [costsOpen, setCostsOpen] = useState(false)
  // The review modal, kept here so it stays open while the checklist beside
  // the AI summary re-renders; `nonce` mounts it afresh each time it opens.
  const [review, setReview] = useState<{ kind: ReviewKind; nonce: number } | null>(null)

  // The period shown, from the URL (?view=quarter&period=2026-Q3); a kind's
  // default period when there's none or it isn't offered.
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const today = reportingToday()
  const viewParam = searchParams.get('view') as PeriodKind | null
  const kind: PeriodKind = PERIOD_KINDS.some((k) => k.kind === viewParam) ? (viewParam as PeriodKind) : 'month'
  const periodParam = searchParams.get('period')
  const period: OverviewPeriod = useMemo(() => {
    const requested = { kind, key: periodParam ?? '' }
    return periodParam && isValidPeriod(requested, today) ? requested : defaultPeriod(kind, today)
  }, [kind, periodParam, today])
  const periodChoices = useMemo(() => periodOptions(period.kind, today), [period.kind, today])

  function choosePeriod(next: OverviewPeriod) {
    const params = new URLSearchParams(searchParams.toString())
    params.set('view', next.kind)
    if (next.kind === 'all') params.delete('period')
    else params.set('period', next.key)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  // Cost entry and month close are for the chosen month (or the default one).
  const monthId = period.kind === 'month' ? period.key : defaultPeriod('month', today).key
  // Cached (see hooks/useApiQueries.ts): a period seen before shows at once.
  const funnelQuery = usePeriodFunnelQuery(period)
  const funnel = funnelQuery.data ?? null
  const funnelError = funnelQuery.error ? funnelQuery.error.message || 'Unable to load leads' : null
  const overviewQuery = useOverview(monthId)
  const overview = overviewQuery.data ?? null
  const status: 'loading' | 'loaded' | 'error' = overviewQuery.isPending ? 'loading' : overviewQuery.isError ? 'error' : 'loaded'
  const errorMessage = overviewQuery.error ? overviewQuery.error.message || 'Unable to load overview' : null
  const queryClient = useQueryClient()

  // Links from the Alerts page: ?review=awaiting|stale opens the review modal
  // and ?costs=open the cost panel, once the month's figures are in. The
  // parameter is then dropped, so a reload doesn't open it again.
  const reviewParam = searchParams.get('review')
  const costsParam = searchParams.get('costs')
  const checklist = funnel?.checklist ?? null
  const checklistReady = Boolean(checklist)
  const overviewLoaded = Boolean(overview)
  useEffect(() => {
    if (!reviewParam && !costsParam) return
    if (reviewParam && !checklistReady) return
    if (costsParam && !overviewLoaded) return
    // Only when there's something to review (it may have been done since the alert was shown).
    const pending = reviewParam === 'awaiting' ? checklist?.awaitingLeads : reviewParam === 'stale' ? checklist?.staleLeads : null
    if (pending && pending.length > 0) setReview({ kind: reviewParam as ReviewKind, nonce: Date.now() })
    if (costsParam === 'open') {
      setCostsOpen(true)
      requestAnimationFrame(() => document.getElementById('enter-costs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
    const params = new URLSearchParams(window.location.search)
    params.delete('review')
    params.delete('costs')
    router.replace(`${window.location.pathname}?${params.toString()}`, { scroll: false })
  }, [reviewParam, costsParam, checklistReady, checklist, overviewLoaded, router])

  // A save changes the month's overview and the funnel's cost.
  const refreshMonth = useCallback(
    (periodId: string) => (currentProject ? invalidateMonthData(queryClient, currentProject.id, periodId) : Promise.resolve()),
    [queryClient, currentProject],
  )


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
    setChannelSnapshot(emptyChannelSnapshot)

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
    ]).then(([websiteResult, socialResult]) => {
      if (cancelled) return
      setChannelSnapshot({ website: settleWebsite(websiteResult), social: settleSocial(socialResult) })
    })

    return () => {
      cancelled = true
    }
  }, [idToken, currentProject, overview])

  usePageHeader(
    'Overview',
    overview ? (
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5" aria-label="Data source status">
        <SourceBadge snapshot={channelSnapshot.website} label="GA4" />
        <SourceBadge snapshot={channelSnapshot.social} label="HubSpot" />
        <StatusPill tone={overview.inputs.investmentEntered ? 'neutral' : 'caution'}>
          {overview.inputs.investmentEntered ? 'Investment: entered' : 'Investment: not entered'}
        </StatusPill>
      </div>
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
      await refreshMonth(overview.period.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save')
    }
  }

  // The checklist's "Enter costs": opens the cost panel and brings it into view.
  function openCosts() {
    setCostsOpen(true)
    requestAnimationFrame(() => document.getElementById('enter-costs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  // The checklist's Close button: closes the month, then refreshes.
  async function handleClose() {
    if (!idToken || !currentProject || !overview) return
    setClosing(true)
    try {
      await closePeriod(idToken, currentProject.id, overview.period.id)
      toast.success(`${overview.period.label} closed`)
      await refreshMonth(overview.period.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to close the month')
    } finally {
      setClosing(false)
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
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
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

  const funnelSections = funnelError ? (
    <FunnelError message={funnelError} />
  ) : funnel ? (
    <>
      <FromLeadToClient funnel={funnel} />
      <WhatItCost funnel={funnel} />
      <LeadsByMonth funnel={funnel} />
    </>
  ) : (
    <FunnelSkeleton />
  )

  // Cost entry and month close for the chosen month, tucked away: the
  // funnel's cost comes from Google Ads.
  const costPanel = overview ? (
    <Collapsible open={costsOpen} onOpenChange={setCostsOpen} id="enter-costs" className="scroll-mt-6">
      <CollapsibleTrigger render={<Button variant="outline" size="sm" className="group w-fit" />}>
        Enter costs for {overview.period.label}
        <ChevronDown data-icon="inline-end" className="transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-4">
      <Card>
        <CardHeader>
          <CardTitle>Costs for {overview.period.label}</CardTitle>
          <CardDescription>
            The all-in amount Ducere paid, plus any media figure that is not coming from a live source. Used by the
            AI overview and when closing the month.
          </CardDescription>
        </CardHeader>

        <CardContent className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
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
                <StatusPill tone="positive" dot>From BigQuery</StatusPill>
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
      </CollapsibleContent>
    </Collapsible>
  ) : null

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <Tabs value={period.kind} onValueChange={(value) => choosePeriod(defaultPeriod(value as PeriodKind))} className="gap-8">
        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <TabsList variant="line" aria-label="Overview period">
              {PERIOD_KINDS.map(({ kind, label }) => (
                <TabsTrigger key={kind} value={kind}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            {period.kind !== 'all' ? (
              <Select
                items={periodChoices.map((option) => ({ value: option.key, label: option.label }))}
                value={period.key}
                onValueChange={(value) => value && choosePeriod({ kind: period.kind, key: String(value) })}
              >
                <SelectTrigger size="sm" className="min-w-44 bg-card" aria-label={`Choose a ${period.kind}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {periodChoices.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{PERIOD_INTROS[period.kind]}</p>
        </header>

        {status === 'loading' ? <OverviewSkeleton /> : null}

        {status === 'error' ? (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Unable to load overview</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        ) : null}

        {status === 'loaded' && overview && idToken ? (
          <div className="flex flex-col gap-8">
            {period.kind === 'month' ? (
              <>
                {/* An open month is the default, so only a closed or restated one is flagged. */}
                {overview.period.status !== 'open' || overview.period.restated ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    {overview.period.status !== 'open' ? <StatusPill>Closed {formatDate(overview.period.closedAt)}</StatusPill> : null}
                    {overview.period.restated ? <StatusPill tone="caution">Restated</StatusPill> : null}
                    {overview.period.restated && overview.period.restateReason ? (
                      <span>
                        Restated {formatDate(overview.period.restatedAt)} by {overview.period.restatedBy}: {overview.period.restateReason}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <AiOverviewSection
                  idToken={idToken}
                  projectId={currentProject.id}
                  year={Number(period.key.slice(0, 4))}
                  granularity="month"
                  focus={period.key}
                  aside={
                    funnel?.checklist ? (
                      <CloseChecklist
                        funnel={funnel}
                        costsEntered={overview.inputs.investmentEntered}
                        status={overview.period.status}
                        closing={closing}
                        onClose={handleClose}
                        onEnterCosts={openCosts}
                        onReview={(kind) => setReview({ kind, nonce: Date.now() })}
                      />
                    ) : null
                  }
                />
                {funnelSections}
                {costPanel}
              </>
            ) : period.kind === 'quarter' ? (
              <AiOverviewSection idToken={idToken} projectId={currentProject.id} year={Number(period.key.slice(0, 4))} focus={period.key}>
                {funnelSections}
              </AiOverviewSection>
            ) : (
              <>
                {funnel ? <PeriodTotals funnel={funnel} /> : null}
                <AiOverviewSection
                  idToken={idToken}
                  projectId={currentProject.id}
                  // The quarter table shows a calendar year: the chosen one, else this year.
                  year={Number((period.kind === 'year' && period.key !== LAST_12_MONTHS ? period.key : reportingToday()).slice(0, 4))}
                  show="table"
                >
                  {funnelSections}
                </AiOverviewSection>
              </>
            )}
            <FunnelDefinitions />
            {review && funnel?.checklist ? (
              <ReviewLeadsDialog
                key={review.nonce}
                open
                onOpenChange={(next) => !next && setReview(null)}
                kind={review.kind}
                leads={review.kind === 'awaiting' ? funnel.checklist.awaitingLeads : funnel.checklist.staleLeads}
                monthKey={funnel.period.key}
                monthLabel={funnel.period.label}
              />
            ) : null}
          </div>
        ) : null}
      </Tabs>
    </main>
  )
}
