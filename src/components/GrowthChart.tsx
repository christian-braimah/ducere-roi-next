'use client'

import { useMemo } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { bucketLabel, type Granularity } from '@/lib/monthRange'

export type TrendSeries = { key: string; label: string; color: string }
// One point per bucket: `xKey` holds the bucket ('YYYY-MM' for a month,
// 'YYYY-MM-DD' for a day or a week's first day), the rest are series values.
export type TrendPoint = Record<string, number | string | null>
export type TrendChartType = 'line' | 'area' | 'bar'

// Rounds up to a "clean" axis max (1/2/5 x a power of ten) rather than the
// raw data max, so y-axis ticks land on round numbers.
function niceMax(value: number): number {
  if (value <= 0) return 10
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)))
  const normalized = value / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * magnitude
}

function numberAt(point: TrendPoint, key: string): number | null {
  const value = point[key]
  if (value == null) return null
  return typeof value === 'number' ? value : 0
}

// Generic trend chart (by day, week or month) — used for the Website page's Active/
// New users, the Website page's traffic-by-channel breakdown, and the
// Overview page's investment and clients-won trends. Built on shadcn Chart (Recharts).
// Per the dataviz skill: 2px lines, 4px end-markers with a surface ring, a
// legend for >= 2 series, direct end-labels, and a crosshair+tooltip hover
// layer. `series` must be a fixed, pre-validated categorical set (see
// GrowthChart usages for how each caller picked its colors) — this
// component doesn't generate or reorder hues itself.
export default function GrowthChart({
  data,
  series,
  ariaLabel,
  type = 'line',
  xKey = 'month',
  granularity = 'month',
  sparse = false,
}: {
  data: TrendPoint[]
  series: TrendSeries[]
  ariaLabel: string
  type?: TrendChartType
  /** The field holding each point's bucket. */
  xKey?: string
  /** How the buckets are labelled: by day, week or month. */
  granularity?: Granularity
  /**
   * Values exist only in some buckets (e.g. a rate in weeks something was
   * sent): draw a dot on each and join them across the empty buckets.
   */
  sparse?: boolean
}) {
  const maxValue = useMemo(
    () => {
      const values = data.flatMap((d) => series.map((s) => numberAt(d, s.key))).filter((value): value is number => value != null)
      return niceMax(Math.max(1, ...values))
    },
    [data, series],
  )
  const chartConfig = useMemo(
    () =>
      series.reduce<ChartConfig>((config, item) => {
        config[item.key] = { label: item.label, color: item.color }
        return config
      }, {}),
    [series],
  )

  if (data.length === 0) {
    return <p className="text-xs text-muted-foreground">No data for this range yet.</p>
  }

  const commonAxes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis
        dataKey={xKey}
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
        width={58}
        domain={[0, maxValue]}
        tickFormatter={(value) => Number(value).toLocaleString('en-US')}
      />
      <ChartTooltip
        cursor={false}
        content={
          <ChartTooltipContent
            labelFormatter={(label) => bucketLabel(String(label), granularity, true)}
          />
        }
      />
      <Legend />
    </>
  )

  if (type === 'area') {
    return (
      <ChartContainer config={chartConfig} aria-label={ariaLabel} className="aspect-auto h-64 w-full">
        <AreaChart data={data} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
          {commonAxes}
          {series.map((item) => (
            <Area
              key={item.key}
              dataKey={item.key}
              name={item.label}
              type="monotone"
              stackId="traffic"
              stroke={item.color}
              fill={item.color}
              fillOpacity={0.22}
            />
          ))}
        </AreaChart>
      </ChartContainer>
    )
  }

  if (type === 'bar') {
    return (
      <ChartContainer config={chartConfig} aria-label={ariaLabel} className="aspect-auto h-64 w-full">
        <BarChart data={data} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
          {commonAxes}
          {series.map((item) => (
            <Bar
              key={item.key}
              dataKey={item.key}
              name={item.label}
              fill={item.color}
              radius={4}
            />
          ))}
        </BarChart>
      </ChartContainer>
    )
  }

  return (
    <ChartContainer config={chartConfig} aria-label={ariaLabel} className="aspect-auto h-64 w-full">
      <LineChart data={data} margin={{ top: 12, right: 18, left: 0, bottom: 0 }} accessibilityLayer>
        {commonAxes}
        {series.map((item) => (
          <Line
            key={item.key}
            dataKey={item.key}
            name={item.label}
            type="monotone"
            stroke={item.color}
            strokeWidth={2}
            dot={sparse ? { r: 3, fill: item.color } : data.length === 1}
            connectNulls={sparse}
            activeDot={{ r: 4 }}
          />
        ))}
      </LineChart>
    </ChartContainer>
  )
}
