'use client'

import { useEffect, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { getMonthFunnel } from '@/services/overviewService'
import type { FunnelCost, MonthFunnel } from '@/lib/leadFunnel'
import { compareMetric } from '@/lib/compare'
import { formatDate } from '@/lib/formatDate'
import StatCard from '@/components/StatCard'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const money = (value: number | null) => (value == null ? '—' : usd.format(value))
const monthOnly = (label: string) => label.split(' ')[0]

// "vs August", or "vs Aug 01 – Aug 08" while the month runs.
function comparedWith(funnel: MonthFunnel) {
  return funnel.focus.inProgress
    ? `vs ${formatDate(funnel.previous.from).slice(0, 6)} – ${formatDate(funnel.previous.to).slice(0, 6)}`
    : `vs ${monthOnly(funnel.previous.label)}`
}

function FunnelSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-28" />
      ))}
    </div>
  )
}

function FromLeadToClient({ funnel }: { funnel: MonthFunnel }) {
  const { current, prior } = funnel
  const versus = comparedWith(funnel)
  const share = current.leads > 0 ? Math.round((current.qualified / current.leads) * 100) : null
  const totals = funnel.bySource.reduce(
    (sum, row) => ({
      leads: sum.leads + row.leads,
      qualified: sum.qualified + row.qualified,
      notQualified: sum.notQualified + row.notQualified,
      awaiting: sum.awaiting + row.awaiting,
      clients: sum.clients + row.clientsFromPreviousMonth,
    }),
    { leads: 0, qualified: 0, notQualified: 0, awaiting: 0, clients: 0 },
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>From Lead to Client</CardTitle>
        <CardDescription>
          {funnel.focus.label} leads{funnel.focus.inProgress ? ' so far' : ''}, followed until they sign
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Leads this month">
          <StatCard
            label="Leads"
            value={String(current.leads)}
            helper="From HubSpot"
            change={compareMetric(current.leads, prior.leads, 'count', 'upIsGood')}
            comparedWith={versus}
          />
          <StatCard
            label="Reviewed by Advisor"
            value={`${current.reviewed} of ${current.leads}`}
            helper={current.awaiting > 0 ? `${current.awaiting} still awaiting review` : 'All reviewed'}
            tone={current.awaiting > 0 ? 'warning' : 'neutral'}
          />
          <StatCard
            label="Qualified"
            value={String(current.qualified)}
            helper={share == null ? 'No leads yet' : `${share}% of leads`}
            change={compareMetric(current.qualified, prior.qualified, 'count', 'upIsGood')}
            comparedWith={versus}
          />
          <StatCard
            label="Became Client"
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
                <TableHead className="text-right">Not Qualified</TableHead>
                <TableHead className="text-right">Awaiting Review</TableHead>
                <TableHead className="text-right">Clients from {monthOnly(funnel.previous.label)}</TableHead>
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
                  <TableCell className="text-right tabular-nums">{row.clientsFromPreviousMonth}</TableCell>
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

// "Previous: $342", the comparison month's figure for a cost per.
function previousHelper(funnel: MonthFunnel, value: number | null, fallback: string) {
  return value == null ? fallback : `${monthOnly(funnel.previous.label)}: ${money(value)}`
}

function WhatItCost({ funnel }: { funnel: MonthFunnel }) {
  const { current, prior }: { current: FunnelCost; prior: FunnelCost } = funnel.cost
  const ads = funnel.cost.googleAds
  const noSpend = current.spend == null
  const versus = comparedWith(funnel)

  return (
    <Card>
      <CardHeader>
        <CardTitle>What It Cost</CardTitle>
        <CardDescription>Google Ads spend in {funnel.focus.label}, against the leads Google Ads brought in</CardDescription>
      </CardHeader>
      <CardContent>
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Google Ads cost">
          <StatCard
            label="Google Ads Spend"
            value={money(current.spend)}
            helper={noSpend ? 'No Google Ads figure for this month' : (current.note ?? `${ads.leads} Google Ads ${ads.leads === 1 ? 'lead' : 'leads'}`)}
            suppressed={noSpend}
            tone={current.note ? 'warning' : 'neutral'}
            change={current.note || prior.note ? null : compareMetric(current.spend, prior.spend, 'usd', 'neutral')}
            comparedWith={versus}
          />
          <StatCard
            label="Cost per Lead"
            value={money(current.costPerLead)}
            helper={noSpend ? 'No spend' : ads.leads === 0 ? 'No Google Ads leads' : previousHelper(funnel, prior.costPerLead, 'Spend ÷ Google Ads leads')}
            suppressed={current.costPerLead == null}
          />
          <StatCard
            label="Cost per Qualified Lead"
            value={money(current.costPerQualified)}
            helper={
              noSpend
                ? 'No spend'
                : ads.qualified === 0
                  ? 'No qualified Google Ads leads yet'
                  : previousHelper(funnel, prior.costPerQualified, 'Spend ÷ qualified Google Ads leads')
            }
            suppressed={current.costPerQualified == null}
          />
          <StatCard
            label="Cost per Client Won"
            value={money(current.costPerClient)}
            helper={
              noSpend
                ? 'No spend'
                : ads.becameClient === 0
                  ? 'No Google Ads lead has signed yet'
                  : previousHelper(funnel, prior.costPerClient, 'Spend ÷ Google Ads clients')
            }
            suppressed={current.costPerClient == null}
          />
        </section>
      </CardContent>
    </Card>
  )
}

const DEFINITIONS: [string, string][] = [
  ['Lead', 'any inbound enquiry with a name and an email or phone number, counted automatically from HubSpot. Ducere Portal records and entries marked "Not a lead" are left out.'],
  ['Source', 'Google Ads when an ad brought them in; otherwise Form (the website form), Zoom (webinar registration) or Other (n8n, added by hand, imports).'],
  ['Qualified', 'marked Qualified or Became client on the Leads page, or a Prospect or Client in the Ducere Portal. The written standard is Rick’s to define, e.g. investable assets and fit.'],
  ['Became client', 'signed an advisory agreement: marked on the Leads page or a Client in the Ducere Portal, credited to the month the lead first arrived.'],
  ['Cost', 'Google Ads spend in the month, divided by the leads Google Ads brought in.'],
]

// The Overview's month funnel: leads by status and source, and what Google
// Ads spent on them, for the month the monthly overview describes.
export function LeadFunnel({ idToken, projectId }: { idToken: string; projectId: string }) {
  const [funnel, setFunnel] = useState<MonthFunnel | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    getMonthFunnel(idToken, projectId)
      .then((data) => !cancelled && setFunnel(data))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'Unable to load leads'))
    return () => {
      cancelled = true
    }
  }, [idToken, projectId])

  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>Unable to load the month&apos;s leads</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  }
  if (!funnel) return <FunnelSkeleton />

  return (
    <>
      <FromLeadToClient funnel={funnel} />
      <WhatItCost funnel={funnel} />
    </>
  )
}

// What the funnel's terms mean, shown at the foot of the month tab.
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
