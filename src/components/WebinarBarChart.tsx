'use client'

import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'

// One column per webinar. Webinars happen a few times a year, so a chart
// bucketed by day or week would be mostly empty: this compares the webinars
// themselves instead. Per the dataviz skill: emphasis form (webinars in the
// selected period in the accent, the rest in de-emphasis gray), columns
// capped at 24px with a 4px rounded cap, values labelled only on the
// emphasised columns, a single series so no legend (the card title names
// it), and a per-column hover tooltip. A webinar without a figure gets no
// column — "No data" under its label — rather than a zero that reads as
// "nobody came".
export type WebinarBarPoint = {
  key: string
  /** Short title, e.g. "Disruption Decoded". */
  title: string
  /** e.g. "Apr '26". */
  dateLabel: string
  value: number | null
  inRange: boolean
  /** Tooltip rows, e.g. [["Joins", "41"], ...]. */
  details: [string, string][]
}

const ACCENT = 'var(--chart-1)'
const DE_EMPHASIS = 'var(--muted-foreground)'

// Rounds up to a clean axis max (1/2/5 × a power of ten).
function niceMax(value: number): number {
  if (value <= 0) return 10
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)))
  const normalized = value / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * magnitude
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

type TickProps = { x?: number | string; y?: number | string; payload?: { value: unknown } }

// Date, short title, and "No data" for a webinar without a figure.
function WebinarTick({ x = 0, y = 0, payload, byKey }: TickProps & { byKey: Map<string, WebinarBarPoint> }) {
  const point = payload ? byKey.get(String(payload.value)) : undefined
  if (!point) return null
  return (
    <g transform={`translate(${x},${y})`}>
      <text textAnchor="middle" className="fill-foreground text-xs font-medium" dy={12}>
        {point.dateLabel}
      </text>
      <text textAnchor="middle" className="fill-muted-foreground text-[11px]" dy={27}>
        {truncate(point.title, 12)}
      </text>
      {point.value == null ? (
        <text textAnchor="middle" className="fill-muted-foreground text-[11px] italic" dy={42}>
          No data
        </text>
      ) : null}
    </g>
  )
}

export default function WebinarBarChart({
  points,
  metricLabel,
  formatValue,
  unit,
  ariaLabel,
}: {
  points: WebinarBarPoint[]
  metricLabel: string
  /** The bare number, as labelled on a column. */
  formatValue: (value: number) => string
  /** Added after the value in the tooltip, e.g. "min". */
  unit?: string
  ariaLabel: string
}) {
  if (points.length === 0) {
    return <p className="text-xs text-muted-foreground">No webinars yet.</p>
  }

  const byKey = new Map(points.map((p) => [p.key, p]))
  // Values are labelled on the emphasised columns only.
  const data = points.map((p) => ({ ...p, label: p.inRange && p.value != null ? formatValue(p.value) : '' }))
  const maxValue = niceMax(Math.max(1, ...points.map((p) => p.value ?? 0)))
  const chartConfig: ChartConfig = { value: { label: metricLabel, color: ACCENT } }

  return (
    <ChartContainer config={chartConfig} aria-label={ariaLabel} className="aspect-auto h-72 w-full">
      <BarChart data={data} margin={{ top: 20, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="key" tickLine={false} axisLine={false} interval={0} height={52} tick={(props: TickProps) => <WebinarTick {...props} byKey={byKey} />} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          width={44}
          domain={[0, maxValue]}
          ticks={[0, 1, 2, 3, 4, 5].map((i) => (maxValue * i) / 5)}
          tickFormatter={(value) => Number(value).toLocaleString('en-US')}
        />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as WebinarBarPoint | undefined) : undefined
            if (!point) return null
            return (
              <div className="grid min-w-48 gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
                <div className="font-medium">{point.title}</div>
                <div className="text-muted-foreground">{point.dateLabel}</div>
                <div className="grid gap-1">
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{metricLabel}</span>
                    <span className="font-mono font-medium tabular-nums">
                      {point.value == null ? 'No data' : `${formatValue(point.value)}${unit ? ` ${unit}` : ''}`}
                    </span>
                  </div>
                  {point.details.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono font-medium tabular-nums">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )
          }}
        />
        <Bar dataKey="value" name={metricLabel} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
          {points.map((point) => (
            <Cell
              key={point.key}
              fill={point.inRange ? ACCENT : DE_EMPHASIS}
              fillOpacity={point.inRange ? 1 : 0.3}
            />
          ))}
          <LabelList dataKey="label" position="top" offset={6} className="fill-foreground text-xs font-medium tabular-nums" />
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}
