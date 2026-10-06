'use client'

import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { formatDate } from '@/lib/formatDate'
import { bucketLabel } from '@/lib/monthRange'
import type { AdvertisingInsights } from '@/services/metricsService'

type SpendSeries = AdvertisingInsights['spendSeries']

export type SpendChartView = 'line' | 'bar'

const chartConfig = {
  cost: { label: 'Spend', color: 'var(--chart-1)' },
} satisfies ChartConfig

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

const SOURCE_NOTE: Record<SpendSeries['points'][number]['source'], string> = {
  export: '',
  entered: 'From the monthly Google Ads report',
  partial: 'Export covers only part of this month',
  missing: 'No figure for this month',
}

// Google Ads spend over the selected range, as a line or bars: by day, week
// or month inside the BigQuery export, or by month (using monthly report
// totals) when the range reaches back before the export began. See
// buildSpendSeries.
export function SpendChart({ series, view = 'line' }: { series: SpendSeries; view?: SpendChartView }) {
  const { granularity, points, monthlyFallbackBefore } = series

  if (points.length === 0) return <p className="text-xs text-muted-foreground">No spend for this range yet.</p>

  // Axes, grid and tooltip, shared by the line and bar views.
  const axes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis
        dataKey="period"
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        minTickGap={16}
        tickFormatter={(value) => bucketLabel(String(value), granularity)}
      />
      <YAxis
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        width={56}
        tickFormatter={(v) => currency.format(Number(v)).replace(/\.00$/, '')}
      />
      <ChartTooltip
        content={
          <ChartTooltipContent
            hideIndicator
            labelFormatter={(label) => bucketLabel(String(label), granularity, true)}
            formatter={(value, _name, item) => {
              const note = SOURCE_NOTE[item.payload.source as SpendSeries['points'][number]['source']]
              return (
                <span className="flex flex-col">
                  <span className="tabular-nums">{value == null ? '—' : currency.format(Number(value))}</span>
                  {note ? <span className="text-muted-foreground">{note}</span> : null}
                </span>
              )
            }}
          />
        }
      />
    </>
  )

  return (
    <div className="flex flex-col gap-2">
      <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full" aria-label={`Google Ads spend by ${granularity}`}>
        {view === 'bar' ? (
          <BarChart data={points} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
            {axes}
            <Bar dataKey="cost" fill="var(--color-cost)" radius={[3, 3, 0, 0]} />
          </BarChart>
        ) : (
          <LineChart data={points} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
            {axes}
            {/* Dots mark each point when there are few of them (e.g. three
                months); a month with no figure leaves a gap, not a zero. */}
            <Line
              dataKey="cost"
              type="monotone"
              stroke="var(--color-cost)"
              strokeWidth={2}
              dot={points.length <= 12 ? { r: 3, fill: 'var(--color-cost)' } : false}
              activeDot={{ r: 4 }}
              connectNulls={false}
            />
          </LineChart>
        )}
      </ChartContainer>
      {monthlyFallbackBefore ? (
        <p className="text-xs text-muted-foreground">
          Shown by month because daily data starts {formatDate(monthlyFallbackBefore)}. Earlier months use the monthly
          totals from the Google Ads report.
        </p>
      ) : null}
    </div>
  )
}
