'use client'

import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { formatDate } from '@/lib/formatDate'
import { bucketLabel } from '@/lib/monthRange'
import type { AdvertisingInsights } from '@/services/metricsService'

type SpendSeries = AdvertisingInsights['spendSeries']

export type SpendChartView = 'line' | 'bar'
export type SpendChartMetric = 'spend' | 'clicks' | 'costPerClick'

const METRIC_LABEL: Record<SpendChartMetric, string> = {
  spend: 'Spend',
  clicks: 'Clicks',
  costPerClick: 'Cost per click',
}

const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

function formatValue(metric: SpendChartMetric, value: number): string {
  return metric === 'clicks' ? count.format(value) : currency.format(value)
}

const chartConfig = {
  value: { label: 'Value', color: 'var(--chart-1)' },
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
export function SpendChart({
  series,
  view = 'line',
  metric = 'spend',
}: {
  series: SpendSeries
  view?: SpendChartView
  metric?: SpendChartMetric
}) {
  const { granularity, monthlyFallbackBefore } = series
  // The plotted value per point; cost per click is blank where there were no clicks.
  const points = series.points.map((point) => ({
    ...point,
    value:
      metric === 'spend'
        ? point.cost
        : metric === 'clicks'
          ? point.clicks
          : point.cost != null && point.clicks
            ? point.cost / point.clicks
            : null,
  }))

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
        tickFormatter={(v) => formatValue(metric, Number(v)).replace(/\.00$/, '')}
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
                  <span className="tabular-nums">
                    {METRIC_LABEL[metric]}: {value == null ? '—' : formatValue(metric, Number(value))}
                  </span>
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
      <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full" aria-label={`Google Ads ${METRIC_LABEL[metric].toLowerCase()} by ${granularity}`}>
        {view === 'bar' ? (
          <BarChart data={points} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
            {axes}
            <Bar dataKey="value" fill="var(--color-value)" radius={[3, 3, 0, 0]} />
          </BarChart>
        ) : (
          <LineChart data={points} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
            {axes}
            {/* Dots mark each point when there are few of them (e.g. three
                months); a month with no figure leaves a gap, not a zero. */}
            <Line
              dataKey="value"
              type="monotone"
              stroke="var(--color-value)"
              strokeWidth={2}
              dot={points.length <= 12 ? { r: 3, fill: 'var(--color-value)' } : false}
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
