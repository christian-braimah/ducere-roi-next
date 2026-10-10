'use client'

import { Updating } from '@/components/Updating'
import { PageLoading } from '@/components/PageSkeletons'
import { StatusPill } from '@/components/StatusPill'
import { useCallback, useEffect, useMemo, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowRight, CircleAlert } from 'lucide-react'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import { useMonthLeads, useOverview, useSetLeadOutcome } from '@/hooks/useApiQueries'
import {
  type MonthLead,
  type Overview,
} from '@/services/overviewService'
import {
  AWAITING_REVIEW,
  IN_PROGRESS_STATUSES,
  NEW_LEAD_STATUSES,
} from '@/lib/leadSources'
import { toast } from 'sonner'
import { formatDate, formatMonth } from '@/lib/formatDate'
import { recentMonthIds, reportingToday } from '@/lib/monthRange'
import { TRACKING_START_MONTH } from '@/lib/overviewPeriods'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { AddLeadDialog } from '@/components/leads/AddLeadDialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { WarehouseStatus } from '@/components/leads/WarehouseStatus'
import { asInProgress, LeadStatus, type SaveOutcome } from '@/components/leads/LeadStatus'
import { LeadFilterBar, type LeadFilter } from '@/components/leads/LeadFilters'

const AWAITING = AWAITING_REVIEW

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

// "2026-09" → "September 2026".
function monthName(monthId: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${monthId}-01T00:00:00Z`),
  )
}


// Name, with how to reach them underneath.
function LeadName({ lead }: { lead: MonthLead }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="font-medium">{lead.name}</span>
      <span className="truncate text-xs text-muted-foreground">{lead.email ?? lead.phone}</span>
    </div>
  )
}

// The lead's advisor: the Ducere Portal's when it has one.
const advisorOf = (lead: MonthLead) => lead.portal?.advisor ?? lead.advisor

// The status, with the advisor in small text underneath.
function StatusCell({ lead, children }: { lead: MonthLead; children: ReactNode }) {
  const advisor = advisorOf(lead)
  return (
    <div className="flex flex-col items-start gap-1">
      {children}
      {advisor ? <span className="text-xs text-muted-foreground">Advisor: {advisor}</span> : null}
    </div>
  )
}

// Where a lead came from: HubSpot's Record source detail 1 and Original
// Traffic Source Drill-Down 1, relabelled (see leadOrigin.ts).
function OriginHeads() {
  return (
    <>
      <TableHead>Record source</TableHead>
      <TableHead>Traffic source</TableHead>
    </>
  )
}

function OriginCells({ lead }: { lead: MonthLead }) {
  const { cameInThrough, trafficSource } = lead.origin
  return (
    <>
      <TableCell className={cn(!cameInThrough && 'text-muted-foreground')}>{cameInThrough ?? '—'}</TableCell>
      <TableCell className={cn(!trafficSource && 'text-muted-foreground')}>{trafficSource ?? '—'}</TableCell>
    </>
  )
}

function NewLeadsTable({ leads, onSave }: { leads: MonthLead[]; onSave: SaveOutcome }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Lead</TableHead>
          <TableHead>Arrived</TableHead>
          <OriginHeads />
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {leads.map((lead) => (
          <TableRow
            key={lead.id}
            id={`lead-${lead.id}`}
            className={cn('scroll-mt-24', lead.outcome === AWAITING && 'bg-caution/10 hover:bg-caution/15')}
          >
            <TableCell className="max-w-64">
              <LeadName lead={lead} />
            </TableCell>
            <TableCell>{formatDate(lead.createdAt)}</TableCell>
            <OriginCells lead={lead} />
            <TableCell>
              <StatusCell lead={lead}>
                {lead.portal ? (
                  <WarehouseStatus portal={lead.portal} />
                ) : (
                  <LeadStatus lead={lead} options={NEW_LEAD_STATUSES} onSave={onSave} />
                )}
              </StatusCell>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}


const recordSourceFilter: LeadFilter = {
  key: 'source',
  label: 'Record source',
  valueOf: (lead) => [lead.origin.cameInThrough ?? 'Unknown'],
}

const NEW_LEAD_FILTERS: LeadFilter[] = [
  recordSourceFilter,
  { key: 'status', label: 'Status', valueOf: (lead) => [lead.portal?.status ?? lead.outcome] },
]

const EARLIER_LEAD_FILTERS: LeadFilter[] = [
  { key: 'advisor', label: 'Advisor', valueOf: (lead) => [advisorOf(lead) ?? 'Not assigned'] },
  {
    key: 'from',
    label: 'Status from',
    valueOf: (lead) => [
      !lead.portal ? 'Set on Leads page' : lead.portal.statusFrom === 'portal' ? 'Ducere Portal' : 'HubSpot Lifecycle',
    ],
  },
  recordSourceFilter,
  { key: 'tags', label: 'Tags', valueOf: (lead) => lead.portal?.tags ?? [] },
]

function EarlierLeadsTable({ leads, onSave }: { leads: MonthLead[]; onSave: SaveOutcome }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Lead</TableHead>
          <TableHead>Arrived</TableHead>
          <OriginHeads />
          <TableHead>Where it stands</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {leads.map((lead) => (
          <TableRow key={lead.id} id={`lead-${lead.id}`} className="scroll-mt-24">
            <TableCell className="max-w-64">
              <LeadName lead={lead} />
            </TableCell>
            <TableCell>{formatDate(lead.createdAt)}</TableCell>
            <OriginCells lead={lead} />
            <TableCell>
              <StatusCell lead={lead}>
                {lead.portal ? (
                  <WarehouseStatus portal={lead.portal} />
                ) : (
                  <LeadStatus lead={lead} options={IN_PROGRESS_STATUSES} shownAs={asInProgress} onSave={onSave} />
                )}
              </StatusCell>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function CostFigure({ label, value, helper }: { label: string; value: string; helper: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={cn('text-xl font-semibold tabular-nums', value === 'Not entered' && 'text-muted-foreground')}>
        {value}
      </span>
      <span className="text-xs text-muted-foreground">{helper}</span>
    </div>
  )
}

// The month's costs as the Overview holds them, read-only here: Google Ads
// arrives automatically, the rest is typed in on the Overview.
function MonthCosts({ overview }: { overview: Overview }) {
  const { inputs, headline } = overview
  const googleAds = inputs.googleAdsFromBigQuery ?? (inputs.googleAdsEntered ? inputs.googleAdsManual : null)
  const money = (value: number | null) => (value == null ? 'Not entered' : usd.format(value))
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-3">
        <CostFigure
          label="Google Ads spend"
          value={money(googleAds)}
          helper={inputs.googleAdsFromBigQuery != null ? 'Automatic, from BigQuery' : 'Entered on the Overview'}
        />
        <CostFigure
          label="LinkedIn Ads spend"
          value={money(inputs.linkedinEntered ? inputs.linkedin : null)}
          helper="Entered on the Overview"
        />
        <CostFigure
          label="Total investment"
          value={money(inputs.investmentEntered ? inputs.investment : null)}
          helper="All-in, entered on the Overview"
        />
      </div>
      <p className="border-t pt-4 text-sm text-muted-foreground">
        Media total{' '}
        <span className="font-semibold text-foreground tabular-nums">{money(headline.mediaSpend)}</span>
        {headline.mediaNote ? <span> · {headline.mediaNote}</span> : null}
      </p>
    </div>
  )
}

function TableSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}

// One month at a time: the month's new leads from HubSpot, earlier leads
// still in conversation, and the month's costs. Display only for now:
// outcomes and costs are still entered on the Overview.
export default function LeadsPage() {
  const { currentProject, loading: projectLoading } = useProject()
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const months = useMemo(() => recentMonthIds(12).reverse().filter((id) => id >= TRACKING_START_MONTH), [])
  const requested = searchParams.get('month')
  const month = requested && months.includes(requested) ? requested : reportingToday().slice(0, 7)

  // Cached per month (see hooks/useApiQueries.ts): a month seen before shows
  // at once and refreshes in the background. Costs come from the Overview's
  // month; a failure there doesn't hide the leads.
  const leadsQuery = useMonthLeads(month)
  const overviewQuery = useOverview(month)
  const data = leadsQuery.data ?? null
  const overview = overviewQuery.data ?? null
  const loading = leadsQuery.isPending
  const errorMessage = leadsQuery.error ? leadsQuery.error.message || 'Unable to load leads' : null
  const costsError = overviewQuery.error ? overviewQuery.error.message || 'Unable to load costs' : null

  // A link to one lead (#lead-<id>, e.g. from the Overview's review modal):
  // once the month's leads are shown, scroll to it and highlight it briefly.
  const hasLeads = Boolean(data)
  useEffect(() => {
    if (!hasLeads) return
    const id = window.location.hash.slice(1)
    const row = id.startsWith('lead-') ? document.getElementById(id) : null
    if (!row) return
    row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    row.classList.add('ring-2', 'ring-primary', 'ring-inset')
    const timer = window.setTimeout(() => row.classList.remove('ring-2', 'ring-primary', 'ring-inset'), 2500)
    return () => window.clearTimeout(timer)
  }, [hasLeads])

  // Saves a status: the row changes at once, and is put back with a toast if saving fails.
  const setOutcome = useSetLeadOutcome()
  const saveOutcome: SaveOutcome = useCallback(
    async (lead, outcome, reason) => {
      try {
        await setOutcome.mutateAsync({ lead, outcome, reason })
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to save the status')
        throw err
      }
    },
    [setOutcome],
  )

  // After adding a lead: show the month it counts in.
  function handleLeadAdded(firstContactDate: string) {
    const addedMonth = firstContactDate.slice(0, 7)
    // The lists refresh on their own (useAddLead); only another month needs a jump.
    if (addedMonth !== month && months.includes(addedMonth)) {
      const params = new URLSearchParams(searchParams.toString())
      params.set('month', addedMonth)
      router.push(`${pathname}?${params.toString()}`, { scroll: false })
    }
  }

  const awaiting = data?.leads.filter((lead) => lead.outcome === AWAITING).length ?? 0
  const label = monthName(month)
  const shortLabel = label.split(' ')[0]

  usePageHeader(
    'Leads',
    <Select
      items={months.map((id) => ({ value: id, label: formatMonth(id) }))}
      value={month}
      disabled={loading}
      onValueChange={(value) => {
        if (!value) return
        const params = new URLSearchParams(searchParams.toString())
        params.set('month', String(value))
        router.push(`${pathname}?${params.toString()}`, { scroll: false })
      }}
    >
      <SelectTrigger size="sm" className="min-w-40 bg-card" aria-label="Month">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {months.map((id) => (
          <SelectItem key={id} value={id}>
            {formatMonth(id)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>,
  )

  if (projectLoading) {
    return (
      <PageLoading>
        <TableSkeleton />
      </PageLoading>
    )
  }

  if (!currentProject) {
    return (
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <p className="text-muted-foreground">Create a project on the Overview page to get started.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Every new enquiry from HubSpot for the month and every prospect or client added in the Ducere Portal,
          earlier leads and Ducere Portal prospects still in progress, and the month&apos;s costs. Records from a
          Ducere Portal bulk load aren&apos;t new that month, so they appear only among those still in progress.
        </p>
        {awaiting > 0 ? (
          <StatusPill tone="caution" dot>
            {awaiting} awaiting review
          </StatusPill>
        ) : null}
      </header>

      {errorMessage ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Unable to load leads</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>1. {shortLabel} leads</CardTitle>
          <CardAction>
            <AddLeadDialog onAdded={handleLeadAdded} />
          </CardAction>
        </CardHeader>
        <CardContent>
          {loading ? (
            <TableSkeleton />
          ) : data && data.leads.length > 0 ? (
            <LeadFilterBar prefix="new" filters={NEW_LEAD_FILTERS} leads={data.leads}>
              {(leads) => <NewLeadsTable leads={leads} onSave={saveOutcome} />}
            </LeadFilterBar>
          ) : data ? (
            <p className="text-muted-foreground">No new leads in {label}.</p>
          ) : null}
        </CardContent>
        <CardFooter className="text-xs text-muted-foreground">
          &quot;Not a lead&quot; takes the entry out of every count and cost, so spam never makes leads look cheaper.
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Earlier leads still in progress</CardTitle>
          <CardDescription>
            Qualified leads from past months that have not signed or said no, and every current prospect in the
            Ducere Portal. If a lead became a client, mark it here: the win is credited to the month it first arrived.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <TableSkeleton />
          ) : data && data.earlier.length > 0 ? (
            <LeadFilterBar prefix="earlier" filters={EARLIER_LEAD_FILTERS} leads={data.earlier}>
              {(leads) => <EarlierLeadsTable leads={leads} onSave={saveOutcome} />}
            </LeadFilterBar>
          ) : data ? (
            <p className="text-muted-foreground">No earlier leads are still in progress.</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. {shortLabel} costs</CardTitle>
          <CardDescription>Google Ads arrives automatically. Everything else is entered on the Overview.</CardDescription>
        </CardHeader>
        <CardContent>
          {overviewQuery.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : overview ? (
            // The previous month's costs, dimmed, until this month's arrive.
            <Updating active={overviewQuery.isPlaceholderData}>
              <MonthCosts overview={overview} />
            </Updating>
          ) : (
            <p className="text-muted-foreground">Costs unavailable{costsError ? `: ${costsError}` : '.'}</p>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button variant="outline" nativeButton={false} render={<Link href="/" />}>
          Back to Overview
          <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
    </main>
  )
}
