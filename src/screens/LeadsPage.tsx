'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowRight, CircleAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { usePageHeader } from '../context/PageHeaderContext'
import {
  getMonthLeads,
  getOverview,
  setLeadOutcome,
  type MonthLead,
  type MonthLeads,
  type Overview,
} from '@/services/overviewService'
import {
  AWAITING_REVIEW,
  IN_PROGRESS_STATUSES,
  NEW_LEAD_STATUSES,
  OUTCOME_REASONS,
  STILL_IN_PROGRESS,
  type LeadOutcome,
} from '@/lib/leadSources'
import { toast } from 'sonner'
import { formatDate, formatMonth } from '@/lib/formatDate'
import { recentMonthIds, reportingToday } from '@/lib/monthRange'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { AddLeadDialog } from '@/components/leads/AddLeadDialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { WarehouseStatus } from '@/components/leads/WarehouseStatus'
import { LeadFilterBar, type LeadFilter } from '@/components/leads/LeadFilters'

const AWAITING = AWAITING_REVIEW

type SaveOutcome = (lead: MonthLead, outcome: string, reason: string | null) => Promise<void>
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

// "2026-09" → "September 2026".
function monthName(monthId: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${monthId}-01T00:00:00Z`),
  )
}

// A row of joined status buttons, the chosen one filled in.
function StatusButtons({
  options,
  selected,
  disabled,
  label,
  onSelect,
}: {
  options: readonly string[]
  selected: string | null
  disabled: boolean
  label: string
  onSelect: (status: string) => void
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-md border">
      {options.map((status) => (
        <button
          key={status}
          type="button"
          aria-pressed={selected === status}
          disabled={disabled}
          onClick={() => onSelect(status)}
          className={cn(
            'border-l px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors first:border-l-0 focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
            selected === status
              ? 'bg-foreground font-medium text-background'
              : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {status}
        </button>
      ))}
    </div>
  )
}

// A lead's status: buttons, plus a reason picker for statuses that need one
// (the status is saved once its reason is chosen). `shownAs` maps a stored
// status onto these buttons, e.g. Qualified → Still talking for earlier leads.
function LeadStatus({
  lead,
  options,
  shownAs = (outcome) => outcome,
  onSave,
}: {
  lead: MonthLead
  options: readonly string[]
  shownAs?: (outcome: string) => string
  onSave: SaveOutcome
}) {
  const [pending, setPending] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const current = shownAs(lead.outcome)
  const selected = pending ?? (options.includes(current) ? current : null)
  const reasons = selected ? OUTCOME_REASONS[selected as LeadOutcome] : undefined

  async function save(outcome: string, reason: string | null) {
    setSaving(true)
    try {
      await onSave(lead, outcome, reason)
      setPending(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <StatusButtons
        options={options}
        selected={selected}
        disabled={saving}
        label={`Status for ${lead.name}`}
        onSelect={(status) => {
          if (status === selected) return
          if (OUTCOME_REASONS[status as LeadOutcome]) setPending(status)
          else save(status, null)
        }}
      />
      {reasons ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Reason</span>
          <Select
            items={reasons.map((r) => ({ value: r, label: r }))}
            value={selected === lead.outcome ? lead.outcomeReason : null}
            disabled={saving}
            onValueChange={(reason) => reason && selected && save(selected, String(reason))}
          >
            <SelectTrigger size="sm" className="min-w-52 bg-card" aria-label={`Reason for ${lead.name}`}>
              <SelectValue placeholder="Choose a reason" />
            </SelectTrigger>
            <SelectContent>
              {reasons.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {pending ? (
            <button type="button" className="underline-offset-4 hover:underline" onClick={() => setPending(null)}>
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}
      {saving ? <Spinner className="size-3" /> : null}
    </div>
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
      <TableHead>Record Source</TableHead>
      <TableHead>Traffic Source</TableHead>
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
          <TableRow key={lead.id} className={cn(lead.outcome === AWAITING && 'bg-caution/10 hover:bg-caution/15')}>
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

// The first month the Leads page lists, newest first from there.
const FIRST_MONTH = '2026-09'

// Qualified (or older In conversation) earlier leads show as Still talking.
const asInProgress = (outcome: string) => (STILL_IN_PROGRESS.includes(outcome) ? 'Still talking' : outcome)

const recordSourceFilter: LeadFilter = {
  key: 'source',
  label: 'Record Source',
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
    label: 'Status From',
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
          <TableHead>Where It Stands</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {leads.map((lead) => (
          <TableRow key={lead.id}>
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
          label="Google Ads Spend"
          value={money(googleAds)}
          helper={inputs.googleAdsFromBigQuery != null ? 'Automatic, from BigQuery' : 'Entered on the Overview'}
        />
        <CostFigure
          label="LinkedIn Ads Spend"
          value={money(inputs.linkedinEntered ? inputs.linkedin : null)}
          helper="Entered on the Overview"
        />
        <CostFigure
          label="Total Investment"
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
  const { idToken } = useAuth()
  const { currentProject, loading: projectLoading } = useProject()
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const months = useMemo(() => recentMonthIds(12).reverse().filter((id) => id >= FIRST_MONTH), [])
  const requested = searchParams.get('month')
  const month = requested && months.includes(requested) ? requested : reportingToday().slice(0, 7)

  const [data, setData] = useState<MonthLeads | null>(null)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [costsError, setCostsError] = useState<string | null>(null)

  const fetchMonth = useCallback(async () => {
    if (!idToken || !currentProject) return
    setLoading(true)
    setErrorMessage(null)
    setCostsError(null)
    setData(null)
    setOverview(null)
    // Costs come from the Overview's month; a failure there shouldn't hide the leads.
    const [leadsResult, overviewResult] = await Promise.allSettled([
      getMonthLeads(idToken, currentProject.id, month),
      getOverview(idToken, currentProject.id, month),
    ])
    if (leadsResult.status === 'fulfilled') setData(leadsResult.value)
    else setErrorMessage(leadsResult.reason instanceof Error ? leadsResult.reason.message : 'Unable to load leads')
    if (overviewResult.status === 'fulfilled') setOverview(overviewResult.value)
    else setCostsError(overviewResult.reason instanceof Error ? overviewResult.reason.message : 'Unable to load costs')
    setLoading(false)
  }, [idToken, currentProject, month])

  useEffect(() => {
    fetchMonth()
  }, [fetchMonth])

  // Saves a status and updates the row in place; errors show as a toast.
  const saveOutcome: SaveOutcome = useCallback(
    async (lead, outcome, reason) => {
      if (!idToken || !currentProject) return
      try {
        await setLeadOutcome(idToken, currentProject.id, lead.id, outcome, reason)
        const update = (list: MonthLead[]) =>
          list.map((l) => (l.id === lead.id ? { ...l, outcome, outcomeReason: reason } : l))
        setData((current) => (current ? { ...current, leads: update(current.leads), earlier: update(current.earlier) } : current))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to save the status')
        throw err
      }
    },
    [idToken, currentProject],
  )

  // After adding a lead: show the month it counts in.
  function handleLeadAdded(firstContactDate: string) {
    const addedMonth = firstContactDate.slice(0, 7)
    if (addedMonth !== month && months.includes(addedMonth)) {
      const params = new URLSearchParams(searchParams.toString())
      params.set('month', addedMonth)
      router.push(`${pathname}?${params.toString()}`, { scroll: false })
    } else {
      fetchMonth()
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
      <main className="mx-auto w-full max-w-6xl p-4 md:p-6">
        <Spinner />
      </main>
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
          <Badge variant="outline" className="border-caution/40 text-caution">
            {awaiting} awaiting review
          </Badge>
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
          <CardTitle>1. {shortLabel} Leads</CardTitle>
          {idToken ? (
            <CardAction>
              <AddLeadDialog idToken={idToken} projectId={currentProject.id} onAdded={handleLeadAdded} />
            </CardAction>
          ) : null}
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
          <CardTitle>2. Earlier Leads Still in Progress</CardTitle>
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
          <CardTitle>3. {shortLabel} Costs</CardTitle>
          <CardDescription>Google Ads arrives automatically. Everything else is entered on the Overview.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : overview ? (
            <MonthCosts overview={overview} />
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
