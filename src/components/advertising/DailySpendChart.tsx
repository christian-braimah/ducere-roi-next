'use client'

import { useMemo } from 'react'
import { format, parseISO } from 'date-fns'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { addDays, reportingToday } from '@/lib/monthRange'

type DailySpend = { date: string; cost: number; clicks: number }

const chartConfig = {
  cost: { label: 'Spend', color: 'var(--chart-1)' },
} satisfies ChartConfig

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

// One bar per day of Google Ads spend, so it's clear when the money went
// out. Days without a row (no spend, or before the BigQuery export began)
// show as empty days rather than being skipped, up to today.
export function DailySpendChart({
  range,
  days,
  coverageStart,
}: {
  range: { from: string; to: string }
  days: DailySpend[]
  /** First day the BigQuery export holds; earlier days are unknown, not $0. */
  coverageStart: string | null
}) {
  const data = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d]))
    const today = reportingToday()
    const end = range.to < today ? range.to : today
    const points: { date: string; label: string; cost: number; clicks: number }[] = []
    for (let date = range.from; date <= end; date = addDays(date, 1)) {
      const day = byDate.get(date)
      points.push({ date, label: format(parseISO(date), 'MMM-dd'), cost: day?.cost ?? 0, clicks: day?.clicks ?? 0 })
    }
    return points
  }, [days, range.from, range.to])

  return (
    <div className="flex flex-col gap-2">
      <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full" aria-label="Google Ads spend by day">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            width={56}
            tickFormatter={(v) => currency.format(Number(v)).replace(/\.00$/, '')}
          />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                hideIndicator
                formatter={(value, _name, item) => (
                  <span className="tabular-nums">
                    {currency.format(Number(value))} · {Number(item.payload.clicks)} clicks
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="cost" fill="var(--color-cost)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ChartContainer>
      {coverageStart && coverageStart > range.from ? (
        <p className="text-xs text-muted-foreground">
          The Google Ads export starts on {format(parseISO(coverageStart), 'MMM-dd-yyyy')}, so earlier days in this range
          show no bars. That spend isn&apos;t zero; it hasn&apos;t been exported yet.
        </p>
      ) : null}
    </div>
  )
}
