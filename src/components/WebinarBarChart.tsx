'use client'

import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { useIsPhone } from '@/hooks/useMediaQuery'

// One column per webinar. Webinars happen a few times a year, so a chart
// bucketed by day or week would be mostly empty: this compares the webinars
// themselves instead. Per the dataviz skill: emphasis form (webinars in the
// selected period in the accent, the rest in de-emphasis gray), columns
// capped at 24px with a 4px rounded cap, values labelled only on the
// emphasised columns, a single series so no legend (the card title names
// it), and a per-column hover tooltip. A webinar without a figure is left
// off the chart (a note under it names how many), rather than an empty
// slot or a zero that reads as "nobody came". On phones, or with more
// webinars than fit side by side, the columns turn into rows so the
// titles never overlap.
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

type TickProps = { x?: number | string; y?: number | string; payload?: { value: unknown }; width?: number | string; visibleTicksCount?: number }

// Most columns that fit side by side before titles would collide.
const MAX_COLUMNS = 6

// Date and short title (the full title on hover).
function WebinarTick({ x = 0, y = 0, payload, width, visibleTicksCount, byKey }: TickProps & { byKey: Map<string, WebinarBarPoint> }) {
  const point = payload ? byKey.get(String(payload.value)) : undefined
  if (!point) return null
  // As much of the title as fits its column (about 6.5px a character at 11px).
  const column = Number(width) > 0 && visibleTicksCount ? Number(width) / visibleTicksCount : 80
  const chars = Math.max(10, Math.floor((column - 8) / 6.5))
  return (
    <g transform={`translate(${x},${y})`}>
      <title>{`${point.title} (${point.dateLabel})`}</title>
      <text textAnchor="middle" className="fill-foreground text-xs font-medium" dy={12}>
        {point.dateLabel}
      </text>
      <text textAnchor="middle" className="fill-muted-foreground text-[11px]" dy={27}>
        {truncate(point.title, chars)}
      </text>
    </g>
  )
}

// For rows: date and title on one line, left-aligned, ending at the bar.
function WebinarRowTick({ x = 0, y = 0, payload, byKey, width }: TickProps & { byKey: Map<string, WebinarBarPoint>; width: number }) {
  const point = payload ? byKey.get(String(payload.value)) : undefined
  if (!point) return null
  return (
    <g transform={`translate(${Number(x) - 6},${y})`}>
      <title>{`${point.title} (${point.dateLabel})`}</title>
      <text textAnchor="end" dy={4} className="text-xs">
        <tspan className="fill-foreground font-medium">{point.dateLabel}</tspan>
        <tspan className="fill-muted-foreground" dx={6}>
          {truncate(point.title, width > 180 ? 20 : 16)}
        </tspan>
      </text>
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
  const isPhone = useIsPhone()
  if (points.length === 0) {
    return <p className="text-xs text-muted-foreground">No webinars yet.</p>
  }

  const shown = points.filter((p) => p.value != null)
  const hidden = points.length - shown.length
  const hiddenNote =
    hidden > 0 ? (
      <p className="mt-2 text-xs text-muted-foreground">
        {hidden === 1 ? '1 webinar has' : `${hidden} webinars have`} no {metricLabel.toLowerCase()} figure and {hidden === 1 ? 'isn’t' : 'aren’t'} shown.
      </p>
    ) : null
  if (shown.length === 0) {
    return <p className="text-xs text-muted-foreground">No {metricLabel.toLowerCase()} figures for these webinars yet.</p>
  }

  const byKey = new Map(shown.map((p) => [p.key, p]))
  // Values are labelled on the emphasised columns only.
  const data = shown.map((p) => ({ ...p, label: p.inRange && p.value != null ? formatValue(p.value) : '' }))
  const maxValue = niceMax(Math.max(1, ...shown.map((p) => p.value ?? 0)))
  const chartConfig: ChartConfig = { value: { label: metricLabel, color: ACCENT } }
  const asRows = isPhone || shown.length > MAX_COLUMNS

  const tooltip = (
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
  )
  const cells = shown.map((point) => (
    <Cell key={point.key} fill={point.inRange ? ACCENT : DE_EMPHASIS} fillOpacity={point.inRange ? 1 : 0.3} />
  ))

  if (asRows) {
    const labelWidth = isPhone ? 168 : 200
    return (
      <div>
        <ChartContainer
          config={chartConfig}
          aria-label={ariaLabel}
          className="aspect-auto w-full"
          style={{ height: Math.max(160, shown.length * 36 + 24) }}
        >
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }} accessibilityLayer>
            <CartesianGrid horizontal={false} />
            <XAxis type="number" hide domain={[0, maxValue]} />
            <YAxis
              type="category"
              dataKey="key"
              tickLine={false}
              axisLine={false}
              width={labelWidth}
              interval={0}
              tick={(props: TickProps) => <WebinarRowTick {...props} byKey={byKey} width={labelWidth} />}
            />
            {tooltip}
            <Bar dataKey="value" name={metricLabel} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {cells}
              <LabelList dataKey="label" position="right" offset={6} className="fill-foreground text-xs font-medium tabular-nums" />
            </Bar>
          </BarChart>
        </ChartContainer>
        {hiddenNote}
      </div>
    )
  }

  return (
    <div>
      <ChartContainer config={chartConfig} aria-label={ariaLabel} className="aspect-auto h-72 w-full">
        <BarChart data={data} margin={{ top: 20, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="key" tickLine={false} axisLine={false} interval={0} height={40} tick={(props: TickProps) => <WebinarTick {...props} byKey={byKey} />} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            width={44}
            domain={[0, maxValue]}
            ticks={[0, 1, 2, 3, 4, 5].map((i) => (maxValue * i) / 5)}
            tickFormatter={(value) => Number(value).toLocaleString('en-US')}
          />
          {tooltip}
          <Bar dataKey="value" name={metricLabel} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {cells}
            <LabelList dataKey="label" position="top" offset={6} className="fill-foreground text-xs font-medium tabular-nums" />
          </Bar>
        </BarChart>
      </ChartContainer>
      {hiddenNote}
    </div>
  )
}
