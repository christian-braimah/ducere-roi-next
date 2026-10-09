'use client'

import { useState } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Handshake,
  ListChecks,
  Megaphone,
  Tag,
  Target,
  Trophy,
  Users,
} from 'lucide-react'
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from 'recharts'
import type { FunnelMonth, PeriodFunnel } from '@/lib/leadFunnel'
import { compareMetric } from '@/lib/compare'
import { formatDate } from '@/lib/formatDate'
import { cn } from '@/lib/utils'
import StatCard from '@/components/StatCard'
import { IconTile } from '@/components/IconTile'
import type { ReviewKind } from './ReviewLeadsDialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const money = (value: number | null) => (value == null ? '—' : usd.format(value))
const firstWord = (label: string) => label.split(' ')[0]

// "vs August", "vs Q3 2026", or "vs Sep 01 – Sep 08" while the period runs.
function comparedWith(funnel: PeriodFunnel): string | null {
  const { comparison, period } = funnel
  if (!comparison) return null
  if (period.inProgress) return `vs ${formatDate(comparison.from).slice(0, 6)} – ${formatDate(comparison.to).slice(0, 6)}`
  return `vs ${period.kind === 'month' ? firstWord(comparison.label) : comparison.label}`
}

export function FunnelSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  )
}

export function FunnelError({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>Unable to load the period&apos;s leads</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

export function FromLeadToClient({ funnel }: { funnel: PeriodFunnel }) {
  const { current, prior, period } = funnel
  const versus = comparedWith(funnel)
  const share = current.leads > 0 ? Math.round((current.qualified / current.leads) * 100) : null
  const change = (now: number, before: number | undefined) =>
    before == null ? null : compareMetric(now, before, 'count', 'upIsGood')
  const totals = funnel.bySource.reduce(
    (sum, row) => ({
      leads: sum.leads + row.leads,
      qualified: sum.qualified + row.qualified,
      notQualified: sum.notQualified + row.notQualified,
      awaiting: sum.awaiting + row.awaiting,
      clients: sum.clients + row.clients,
    }),
    { leads: 0, qualified: 0, notQualified: 0, awaiting: 0, clients: 0 },
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>From lead to client</CardTitle>
        <CardDescription>
          {period.kind === 'all' ? 'Every lead since the first one in HubSpot' : `${period.label} leads`}
          {period.inProgress ? ' so far' : ''}, followed until they sign
          {funnel.reviewed ? '' : '. Advisor review began September 2026, so earlier leads only count as qualified or clients where the Ducere Portal matched them'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Leads">
          <StatCard
            variant="filled"
            label="Leads"
            icon={Users}
            iconTone="brand"
            value={String(current.leads)}
            helper="From HubSpot"
            change={change(current.leads, prior?.leads)}
            comparedWith={versus}
          />
          <StatCard
            variant="filled"
            label="Reviewed by advisor"
            icon={ListChecks}
            iconTone="brand"
            value={`${current.reviewed} of ${current.leads}`}
            helper={current.awaiting > 0 ? `${current.awaiting} still awaiting review` : 'All reviewed'}
            tone={current.awaiting > 0 ? 'warning' : 'neutral'}
          />
          <StatCard
            variant="filled"
            label="Qualified"
            icon={BadgeCheck}
            iconTone="positive"
            value={String(current.qualified)}
            helper={share == null ? 'No leads yet' : `${share}% of leads`}
            change={funnel.reviewedComparison ? change(current.qualified, prior?.qualified) : null}
            comparedWith={versus}
          />
          <StatCard
            variant="filled"
            label="Became client"
            icon={Handshake}
            iconTone="positive"
            value={String(current.becameClient)}
            helper="Signing usually takes months"
          />
        </section>

        <section className="flex flex-col gap-2" aria-label="Leads by source">
          <p className="text-sm">
            <span className="font-medium">By source</span>{' '}
            <span className="text-muted-foreground">The ad that brought them, otherwise how they got in touch</span>
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">Qualified</TableHead>
                <TableHead className="text-right">Not qualified</TableHead>
                <TableHead className="text-right">Awaiting review</TableHead>
                <TableHead className="text-right">{funnel.clientsColumn.label}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {funnel.bySource.map((row) => (
                <TableRow key={row.source}>
                  <TableCell>{row.source}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.leads}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{row.qualified}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.notQualified}</TableCell>
                  <TableCell className="text-right tabular-nums text-caution">{row.awaiting}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.clients}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="font-medium">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{totals.leads}</TableCell>
                <TableCell className="text-right tabular-nums">{totals.qualified}</TableCell>
                <TableCell className="text-right tabular-nums">{totals.notQualified}</TableCell>
                <TableCell className="text-right tabular-nums text-caution">{totals.awaiting}</TableCell>
                <TableCell className="text-right tabular-nums">{totals.clients}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </section>
      </CardContent>
    </Card>
  )
}

export function WhatItCost({ funnel }: { funnel: PeriodFunnel }) {
  const { current, prior, googleAds: ads } = funnel.cost
  const noSpend = current.spend == null
  const priorLabel = funnel.comparison ? (funnel.period.kind === 'month' ? firstWord(funnel.comparison.label) : funnel.comparison.label) : null
  // "August: $342", the comparison period's figure for a cost per.
  const before = (value: number | null | undefined, fallback: string) =>
    value == null || !priorLabel ? fallback : `${priorLabel}: ${money(value)}`

  return (
    <Card>
      <CardHeader>
        <CardTitle>What {funnel.period.kind === 'all' ? 'It cost, all time' : `${funnel.period.label} cost`}</CardTitle>
        <CardDescription>Google Ads spend, against the leads Google Ads brought in</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Google Ads cost">
          <StatCard
            variant="filled"
            label="Google Ads spend"
            icon={Megaphone}
            value={money(current.spend)}
            helper={noSpend ? 'No Google Ads figure' : (current.note ?? `${ads.leads} Google Ads ${ads.leads === 1 ? 'lead' : 'leads'}`)}
            suppressed={noSpend}
            tone={current.note ? 'warning' : 'neutral'}
            change={current.note || prior?.note || !prior ? null : compareMetric(current.spend, prior.spend, 'usd', 'neutral')}
            comparedWith={comparedWith(funnel)}
          />
          <StatCard
            variant="filled"
            label="Cost per lead"
            icon={Tag}
            value={money(current.costPerLead)}
            helper={noSpend ? 'No spend' : ads.leads === 0 ? 'No Google Ads leads' : before(prior?.costPerLead, 'Spend ÷ Google Ads leads')}
            suppressed={current.costPerLead == null}
          />
          <StatCard
            variant="filled"
            label="Cost per qualified lead"
            icon={Target}
            value={money(current.costPerQualified)}
            helper={
              noSpend
                ? 'No spend'
                : ads.qualified === 0
                  ? 'No qualified Google Ads leads yet'
                  : before(prior?.costPerQualified, 'Spend ÷ qualified Google Ads leads')
            }
            suppressed={current.costPerQualified == null}
          />
          <StatCard
            variant="filled"
            label="Cost per client won"
            icon={Trophy}
            value={money(current.costPerClient)}
            helper={
              noSpend
                ? 'No spend'
                : ads.becameClient === 0
                  ? 'No Google Ads lead has signed yet'
                  : before(prior?.costPerClient, 'Spend ÷ Google Ads clients')
            }
            suppressed={current.costPerClient == null}
          />
        </section>
      </CardContent>
    </Card>
  )
}

const chartConfig = {
  qualified: { label: 'Qualified', color: 'var(--chart-1)' },
  rest: { label: 'Leads', color: 'var(--muted-foreground)' },
} satisfies ChartConfig

type ChartPoint = FunnelMonth & { rest: number; barLabel: string }

// Leads by the month they arrived: the qualified share drawn inside each
// month's bar, with clients won (credited to the arrival month) beneath.
export function LeadsByMonth({ funnel }: { funnel: PeriodFunnel }) {
  if (funnel.byMonth.length === 0) return null
  const data: ChartPoint[] = funnel.byMonth.map((m) => ({
    ...m,
    rest: Math.max(m.leads - m.qualified, 0),
    // A month still to come has no bar or label.
    barLabel: m.upcoming ? '' : `${m.leads} · ${m.qualified}`,
  }))
  const { period } = funnel
  const title =
    period.kind === 'all'
      ? 'All time by month'
      : period.key === 'last12'
          ? 'Last 12 months'
          : `${period.label} by month`
  const hasUnreviewed = data.some((m) => !m.reviewed)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-muted-foreground/30" aria-hidden /> Leads
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-chart-1" aria-hidden /> Qualified
          </span>
          <span>Clients won shown under each month, credited to the month the lead arrived</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="h-56 w-full" aria-label="Leads and qualified leads by month">
          <BarChart data={data} margin={{ top: 20, right: 8, left: 8, bottom: 0 }} barCategoryGap="30%">
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              height={44}
              tick={({ x, y, payload, index }) => (
                <g transform={`translate(${x},${y})`}>
                  <text dy={14} textAnchor="middle" className="fill-muted-foreground text-xs">
                    {payload.value}
                  </text>
                  <text dy={32} textAnchor="middle" className="fill-foreground text-xs font-medium tabular-nums">
                    {data[index]?.upcoming ? 'To come' : `${data[index]?.becameClient ?? 0} won`}
                  </text>
                </g>
              )}
            />
            <YAxis hide allowDecimals={false} domain={[0, (dataMax: number) => Math.max(dataMax, 1)]} />
            <ChartTooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
              content={({ active, payload }) => {
                const point = active ? (payload?.[0]?.payload as ChartPoint | undefined) : undefined
                if (!point || point.upcoming) return null
                return (
                  <div className="grid min-w-40 gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
                    <div className="font-medium">
                      {point.label}
                      {point.reviewed ? '' : ' · before advisor review'}
                    </div>
                    {[
                      ['Leads', point.leads],
                      ['Qualified', point.qualified],
                      ['Became client', point.becameClient],
                    ].map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-mono font-medium tabular-nums">{value}</span>
                      </div>
                    ))}
                  </div>
                )
              }}
            />
            <Bar dataKey="qualified" stackId="leads" fill="var(--color-qualified)" maxBarSize={48} isAnimationActive={false}>
              {data.map((m) => (
                <Cell key={m.month} fillOpacity={m.reviewed ? 1 : 0.4} />
              ))}
            </Bar>
            <Bar dataKey="rest" stackId="leads" fill="var(--color-rest)" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
              {data.map((m) => (
                <Cell key={m.month} fillOpacity={m.reviewed ? 0.3 : 0.15} />
              ))}
              <LabelList dataKey="barLabel" position="top" offset={6} className="fill-foreground text-xs tabular-nums" />
            </Bar>
          </BarChart>
        </ChartContainer>
        <p className="mt-2 text-xs text-muted-foreground">
          Each bar is labelled leads · qualified.
          {hasUnreviewed
            ? ' Before September 2026 there was no advisor review, so those months only show leads the Ducere Portal later matched as qualified or clients.'
            : ''}{' '}
          Recent months keep gaining clients as leads sign.
        </p>
      </CardContent>
    </Card>
  )
}

// The year's or all time's glance: totals, since there's nothing earlier to compare.
export function PeriodTotals({ funnel }: { funnel: PeriodFunnel }) {
  const { current, cost, period } = funnel
  const months = funnel.byMonth.length
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {period.kind === 'all' ? 'All time' : period.key === 'last12' ? 'Last 12 months' : period.label} at a glance
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-[1fr_minmax(0,18rem)]">
        <ul className="flex flex-col gap-4">
          <li className="flex gap-3">
            <IconTile icon={Users} tone="brand" size="sm" />
            <div>
              <p className="font-medium">
                {current.leads} leads, {current.qualified} qualified, {current.becameClient}{' '}
                {current.becameClient === 1 ? 'client' : 'clients'}
              </p>
              <p className="text-sm text-muted-foreground">
                Across {months} {months === 1 ? 'month' : 'months'}; {current.awaiting} still awaiting review.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <IconTile icon={Megaphone} size="sm" />
            <div>
              <p className="font-medium">
                {money(cost.current.spend)} in Google Ads for {cost.googleAds.leads} Google Ads{' '}
                {cost.googleAds.leads === 1 ? 'lead' : 'leads'}
              </p>
              <p className="text-sm text-muted-foreground">{cost.current.note ?? 'Spend from the Google Ads export.'}</p>
            </div>
          </li>
        </ul>
        <div className="flex flex-col gap-2 border-t pt-4 text-sm text-muted-foreground md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <p className="text-xs font-medium tracking-wide uppercase">Data notes</p>
          <p>Leads go back to the first one in HubSpot, in September 2025.</p>
          <p>
            Advisor review began September 2026. Before then, a lead only counts as qualified or a client where the
            Ducere Portal later matched it.
          </p>
          <p>Imported lists, such as outreach lists, aren&apos;t counted as leads.</p>
          {period.inProgress || period.kind === 'all' || period.key === 'last12' ? (
            <p>The current month is still open, so totals may change.</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

// What's left before a month can be closed, and the Close button: progress
// at the top, then one row per item (a count, what it is, and a button that
// deals with it: the review modal, or the cost panel), and Close as the main
// action once everything's done. Closing early shows what's still open.
export function CloseChecklist({
  funnel,
  costsEntered,
  status,
  closing,
  onClose,
  onEnterCosts,
  onReview,
}: {
  funnel: PeriodFunnel
  costsEntered: boolean
  status: 'open' | 'closed'
  closing: boolean
  onClose: () => void
  /** Opens the month's cost entry. */
  onEnterCosts: () => void
  /** Opens the review modal (kept by the page, so it survives this list re-rendering). */
  onReview: (kind: ReviewKind) => void
}) {
  const [checking, setChecking] = useState(false)
  const checklist = funnel.checklist
  if (!checklist) return null
  const month = firstWord(funnel.period.label)
  if (status === 'closed') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CircleCheck className="size-4 text-positive" aria-hidden /> {month} is closed.
      </p>
    )
  }
  const openReview = (kind: ReviewKind) => {
    setChecking(false)
    onReview(kind)
  }
  const enterCosts = () => {
    setChecking(false)
    onEnterCosts()
  }
  const items: { key: string; count: number | null; done: boolean; label: string; action: { label: string; run: () => void } }[] = [
    {
      key: 'review',
      count: checklist.awaiting,
      done: checklist.awaiting === 0,
      label: checklist.awaiting === 0 ? 'Every lead reviewed' : 'awaiting review',
      action: { label: 'Review', run: () => openReview('awaiting') },
    },
    {
      key: 'stale',
      count: checklist.staleInProgress,
      done: checklist.staleInProgress === 0,
      label:
        checklist.staleInProgress === 0
          ? 'Earlier leads up to date'
          : `earlier ${checklist.staleInProgress === 1 ? 'lead' : 'leads'} to update`,
      action: { label: 'Update', run: () => openReview('stale') },
    },
    {
      key: 'costs',
      count: null,
      done: costsEntered,
      label: costsEntered ? 'Costs entered' : 'Costs not entered yet',
      action: { label: 'Enter', run: enterCosts },
    },
  ]
  const open = items.filter((item) => !item.done)
  const done = items.length - open.length
  const ready = open.length === 0 && !funnel.period.inProgress

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">To close {month}</p>
          <span className="text-xs text-muted-foreground tabular-nums">
            {done} of {items.length} done
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={items.length}
          aria-valuenow={done}
          aria-label={`${done} of ${items.length} done`}
        >
          <div className="h-full rounded-full bg-positive transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      </div>

      <ul className="flex flex-col divide-y rounded-lg border">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-3 px-4 py-3.5">
            {item.done ? (
              <CircleCheck className="size-5 shrink-0 text-positive" aria-hidden />
            ) : item.count != null ? (
              <span className="min-w-5 text-center text-lg font-semibold text-caution tabular-nums">{item.count}</span>
            ) : (
              <CircleDot className="size-5 shrink-0 text-caution" aria-hidden />
            )}
            <span className={cn('flex-1 text-sm', item.done && 'text-muted-foreground')}>{item.label}</span>
            {!item.done ? (
              <Button variant="outline" size="sm" onClick={item.action.run}>
                {item.action.label}
                <ArrowRight data-icon="inline-end" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>

      <Button
        type="button"
        size="lg"
        variant={ready ? 'default' : 'outline'}
        disabled={funnel.period.inProgress || closing}
        onClick={() => (ready ? onClose() : setChecking(true))}
      >
        {closing ? <Spinner data-icon="inline-start" /> : null}
        Close {month}
      </Button>
      <p className="text-xs text-muted-foreground">
        {funnel.period.inProgress
          ? `Available once ${month} has ended and the items above are done.`
          : ready
            ? 'Closing locks the month\'s costs. Lead statuses stay editable.'
            : 'Finish the items above first. Figures may change until then.'}
      </p>

      {/* Closing with items still open: say what's left, with a way into each. */}
      <Dialog open={checking} onOpenChange={setChecking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">Before closing {month}</DialogTitle>
            <DialogDescription>
              {open.length === 1 ? 'One thing is' : `${open.length} things are`} still open. Closing locks the month&apos;s figures, so
              finish these first.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col divide-y rounded-lg border">
            {open.map((item) => (
              <li key={item.key} className="flex items-center gap-3 px-4 py-3">
                {item.count != null ? (
                  <span className="min-w-5 text-center text-lg font-semibold text-caution tabular-nums">{item.count}</span>
                ) : (
                  <CircleDot className="size-5 shrink-0 text-caution" aria-hidden />
                )}
                <span className="flex-1 text-sm">{item.label}</span>
                <Button size="sm" onClick={item.action.run}>
                  {item.action.label}
                </Button>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChecking(false)}>
              Not now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  )
}

const DEFINITIONS: [string, string][] = [
  ['Lead', 'any inbound enquiry with a name and an email or phone number, counted automatically from HubSpot. Ducere Portal records, imported lists and entries marked "Not a lead" are left out.'],
  ['Source', 'Google Ads when an ad brought them in; otherwise Form (the website form), Zoom (webinar registration) or Other (n8n, added by hand, imports).'],
  ['Qualified', 'marked Qualified or Became client on the Leads page, or a Prospect or Client in the Ducere Portal. The written standard is Rick’s to define, e.g. investable assets and fit.'],
  ['Became client', 'signed an advisory agreement: marked on the Leads page or a Client in the Ducere Portal, credited to the month the lead first arrived.'],
  ['Cost', 'Google Ads spend in the period, divided by the leads Google Ads brought in.'],
  ['Periods', 'every period uses the same rules, so a quarter always equals the sum of its months. Leads go back to September 2025; advisor review began September 2026, so qualified and clients are only compared between reviewed periods.'],
]

// What the funnel's terms mean, shown at the foot of the Overview.
export function FunnelDefinitions() {
  return (
    <section className="flex flex-col gap-2 text-sm" aria-label="Definitions">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Definitions</h3>
      {DEFINITIONS.map(([term, text]) => (
        <p key={term}>
          <span className="font-medium">{term}:</span> {text}
        </p>
      ))}
    </section>
  )
}
