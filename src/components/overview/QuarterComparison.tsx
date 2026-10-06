'use client'

import { formatDate } from '@/lib/formatDate'
import { useState } from 'react'
import { Info } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import type { MetricFacts, QuarterFacts, QuarterValue } from '@/lib/aiOverview/types'
import { groupMetrics, shownInTable } from '@/lib/aiOverview/groups'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Fragment } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ChangeBadge } from './ChangeBadge'

// A value, with its caveat (partial month coverage, HubSpot limit, "not
// entered") available on hover instead of silently shown as complete.
function ValueCell({ value }: { value: QuarterValue }) {
  if (!value.note) return <span className={value.value == null ? 'text-muted-foreground' : undefined}>{value.display}</span>
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span />}
        className="cursor-help underline decoration-muted-foreground/50 decoration-dotted underline-offset-4"
      >
        <span className={value.value == null ? 'text-muted-foreground' : undefined}>{value.display}</span>
      </TooltipTrigger>
      <TooltipContent>{value.note}</TooltipContent>
    </Tooltip>
  )
}

const chartConfig = { value: { label: 'Value', color: 'var(--chart-1)' } } satisfies ChartConfig

function QuarterChart({ facts }: { facts: QuarterFacts }) {
  const [metricKey, setMetricKey] = useState(facts.metrics[0]?.key)
  const metric = facts.metrics.find((m) => m.key === metricKey) ?? facts.metrics[0]
  if (!metric) return null

  const data = facts.quarters.map((q, i) => ({
    quarter: q.status === 'inProgress' ? `${q.label.split(' ')[0]} so far` : q.label.split(' ')[0],
    value: metric.values[i].value,
  }))
  const format = (v: number) =>
    metric.unit === 'usd'
      ? `$${Math.round(v).toLocaleString('en-US')}`
      : metric.unit === 'percent'
        ? `${v.toFixed(1)}%`
        : Math.round(v).toLocaleString('en-US')

  return (
    <div className="flex flex-col gap-4">
      <Select
        items={facts.metrics.map((m) => ({ value: m.key, label: m.label }))}
        value={metric.key}
        onValueChange={(value) => value && setMetricKey(value as MetricFacts['key'])}
      >
        <SelectTrigger className="w-full sm:w-64" aria-label="Metric to chart">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {groupMetrics(facts.metrics).map((group) => (
            <SelectGroup key={group.key}>
              <SelectLabel>{group.label}</SelectLabel>
              {group.metrics.map((m) => (
                <SelectItem key={m.key} value={m.key}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full" aria-label={`${metric.label} by quarter`}>
        <BarChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="quarter" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} tickMargin={8} width={64} tickFormatter={(v) => format(Number(v))} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
          <Bar dataKey="value" name={metric.label} fill="var(--color-value)" radius={4} />
        </BarChart>
      </ChartContainer>
    </div>
  )
}

// An ⓘ beside a metric's name that shows what it means on hover.
function DefinitionHint({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span />} className="ml-1 inline-flex cursor-help align-middle text-muted-foreground">
        <Info className="size-3.5" aria-label="What this means" />
      </TooltipTrigger>
      <TooltipContent className="max-w-72">{text}</TooltipContent>
    </Tooltip>
  )
}

export function QuarterComparison({ facts: source }: { facts: QuarterFacts }) {
  const facts = {
    ...source,
    metrics: source.metrics.filter((metric) => shownInTable(metric.key)),
  }
  const focusIndex = facts.quarters.findIndex((q) => q.key === facts.focus.key)
  const groups = groupMetrics(facts.metrics)
  const quarterHeading = (i: number) => {
    const q = facts.quarters[i]
    return q.status === 'inProgress' ? `${q.label.split(' ')[0]} so far` : q.label.split(' ')[0]
  }

  return (
    <Card>
      <Tabs defaultValue="table">
        <CardHeader>
          <CardTitle>All Metrics, {facts.year}</CardTitle>
          <CardDescription>
            Changes compare {facts.focus.label}
            {facts.focus.toDate ? ' so far' : ''} with {facts.focus.comparedToDetail}.
            {facts.focus.pending
              ? ` ${facts.focus.pending.label} has too few days to compare yet; its comparison starts ${formatDate(facts.focus.pending.startsOn)}.`
              : ''}
          </CardDescription>
          <CardAction>
            <TabsList>
              <TabsTrigger value="table">Table</TabsTrigger>
              <TabsTrigger value="chart">Chart</TabsTrigger>
            </TabsList>
          </CardAction>
        </CardHeader>
        <CardContent className="pt-4">
          <TabsContent value="table">
            {/* Wide screens: one row per metric, one column per quarter. */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Metric</TableHead>
                    {facts.quarters.map((q, i) => (
                      <TableHead key={q.key} className="text-right">
                        {quarterHeading(i)}
                      </TableHead>
                    ))}
                    <TableHead className="text-right">
                      {facts.focus.label.split(' ')[0]} vs {facts.focus.comparedTo.split(' ')[0]}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((group) => (
                    <Fragment key={group.key}>
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={facts.quarters.length + 2}
                          className="pt-6 pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                        >
                          {group.label}
                        </TableCell>
                      </TableRow>
                      {group.metrics.map((metric) => (
                        <TableRow key={metric.key}>
                          <TableCell className="font-medium">
                            {metric.label}
                            {metric.kind === 'manual' || metric.kind === 'imported' ? (
                              <span className="ml-1 text-muted-foreground">({metric.kind})</span>
                            ) : null}
                            {metric.definition ? <DefinitionHint text={metric.definition} /> : null}
                          </TableCell>
                          {metric.values.map((value, i) => (
                            <TableCell
                              key={facts.quarters[i].key}
                              className={i === focusIndex ? 'text-right font-medium tabular-nums' : 'text-right tabular-nums'}
                            >
                              <ValueCell value={value} />
                            </TableCell>
                          ))}
                          <TableCell className="text-right">
                            <ChangeBadge change={metric.change} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Narrow screens: one compact card per metric. */}
            <div className="flex flex-col gap-6 md:hidden">
              {groups.map((group) => (
                <section key={group.key} className="flex flex-col gap-3">
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{group.label}</h3>
                  <div className="grid gap-5 sm:grid-cols-2">
                    {group.metrics.map((metric) => (
                      <Card key={metric.key} size="sm">
                        <CardHeader>
                          <CardDescription>
                            {metric.label}
                            {metric.kind === 'manual' || metric.kind === 'imported' ? ` (${metric.kind})` : ''}
                          </CardDescription>
                          <CardTitle className="text-2xl tracking-tight tabular-nums group-data-[size=sm]/card:text-2xl">
                            <ValueCell value={metric.values[focusIndex]} />
                          </CardTitle>
                          <CardAction>
                            <ChangeBadge change={metric.change} />
                          </CardAction>
                        </CardHeader>
                        <CardContent>
                          <dl className="grid grid-cols-4 gap-2 text-xs">
                            {facts.quarters.map((q, i) => (
                              <div key={q.key}>
                                <dt className="text-muted-foreground">{q.label.split(' ')[0]}</dt>
                                <dd className="tabular-nums">
                                  <ValueCell value={metric.values[i]} />
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </TabsContent>
          <TabsContent value="chart">
            <QuarterChart facts={facts} />
          </TabsContent>
        </CardContent>
      </Tabs>
    </Card>
  )
}
