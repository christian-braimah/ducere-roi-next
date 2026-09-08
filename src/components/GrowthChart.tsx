'use client'

import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'

export type GrowthPoint = {
  month: string // 'YYYY-MM'
  activeUsers: number
  newUsers: number
}

type SeriesKey = 'activeUsers' | 'newUsers'
type Series = { key: SeriesKey; label: string; color: string }

// Fixed categorical order (never cycled/reassigned) — reuses this app's
// existing --chart-1/--chart-2 tokens (styles.css), validated colorblind-safe
// as a pair via the dataviz skill's validator before use here.
const SERIES: Series[] = [
  { key: 'activeUsers', label: 'Active users', color: 'var(--chart-1)' },
  { key: 'newUsers', label: 'New users', color: 'var(--chart-2)' },
]

const WIDTH = 640
const HEIGHT = 220
const PAD_LEFT = 44
const PAD_RIGHT = 56
const PAD_TOP = 16
const PAD_BOTTOM = 28

function monthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number)
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
}

// Rounds up to a "clean" axis max (1/2/5 x a power of ten) rather than the
// raw data max, so y-axis ticks land on round numbers.
function niceMax(value: number): number {
  if (value <= 0) return 10
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)))
  const normalized = value / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * magnitude
}

// Month-over-month line chart for the Website page (Active vs. New users).
// Plain SVG, no charting library — per the dataviz skill: 2px lines, 4px
// end-markers with a surface ring, a legend (2 series), direct end-labels,
// and a crosshair+tooltip hover layer.
export default function GrowthChart({ data }: { data: GrowthPoint[] }) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)

  const maxValue = useMemo(
    () => niceMax(Math.max(1, ...data.flatMap((d) => [d.activeUsers, d.newUsers]))),
    [data],
  )

  const plotWidth = WIDTH - PAD_LEFT - PAD_RIGHT
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM

  function x(index: number): number {
    return data.length <= 1 ? PAD_LEFT : PAD_LEFT + (plotWidth * index) / (data.length - 1)
  }
  function y(value: number): number {
    return PAD_TOP + plotHeight - (plotHeight * value) / maxValue
  }
  function linePath(key: SeriesKey): string {
    return data.map((d, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(d[key])}`).join(' ')
  }

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(maxValue * fraction))

  function handlePointerMove(event: ReactPointerEvent<SVGRectElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const scale = WIDTH / rect.width
    const relativeX = (event.clientX - rect.left) * scale
    const ratio = data.length <= 1 ? 0 : Math.min(1, Math.max(0, (relativeX - PAD_LEFT) / plotWidth))
    const index = Math.round(ratio * (data.length - 1))
    setHoverIndex(Math.min(data.length - 1, Math.max(0, index)))
  }

  const hovered = hoverIndex !== null ? data[hoverIndex] : null
  const last = data[data.length - 1]

  if (data.length === 0) {
    return <p className="text-xs text-muted-foreground">No data for this range yet.</p>
  }

  return (
    <div className="relative">
      <div className="mb-2 flex items-center gap-4" aria-hidden="true">
        {SERIES.map((s) => (
          <div key={s.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="inline-block h-0.5 w-4 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
          </div>
        ))}
      </div>

      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label="Monthly active and new users trend">
        {yTicks.map((tick) => (
          <g key={tick}>
            <line
              x1={PAD_LEFT}
              x2={WIDTH - PAD_RIGHT}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--border)"
              strokeWidth={1}
            />
            <text x={PAD_LEFT - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="var(--muted-foreground)">
              {tick.toLocaleString('en-US')}
            </text>
          </g>
        ))}

        {data.map((d, i) => (
          <text key={d.month} x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
            {monthLabel(d.month)}
          </text>
        ))}

        {SERIES.map((s) => (
          <path
            key={s.key}
            d={linePath(s.key)}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {last
          ? SERIES.map((s) => (
              <g key={`${s.key}-end`}>
                <circle cx={x(data.length - 1)} cy={y(last[s.key])} r={4} fill={s.color} stroke="var(--card)" strokeWidth={2} />
                <text
                  x={x(data.length - 1) + 8}
                  y={y(last[s.key])}
                  dominantBaseline="middle"
                  fontSize={11}
                  fontWeight={600}
                  fill="var(--foreground)"
                >
                  {last[s.key].toLocaleString('en-US')}
                </text>
              </g>
            ))
          : null}

        {hoverIndex !== null ? (
          <line
            x1={x(hoverIndex)}
            x2={x(hoverIndex)}
            y1={PAD_TOP}
            y2={PAD_TOP + plotHeight}
            stroke="var(--muted-foreground)"
            strokeWidth={1}
            strokeDasharray="2 2"
          />
        ) : null}

        {/* Transparent hit layer spanning the plot area — the crosshair
            tracks the pointer and snaps to the nearest month (see
            dataviz skill: "the crosshair finds the X"). */}
        <rect
          x={PAD_LEFT}
          y={PAD_TOP}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIndex(null)}
        />
      </svg>

      {hovered ? (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-[3px] border border-border bg-popover px-2.5 py-2 text-xs whitespace-nowrap text-popover-foreground shadow-sm"
          style={{ left: `${(x(hoverIndex as number) / WIDTH) * 100}%`, top: 8 }}
        >
          <p className="mb-1 font-medium text-foreground">
            {monthLabel(hovered.month)} {hovered.month.split('-')[0]}
          </p>
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="font-semibold text-foreground">{hovered[s.key].toLocaleString('en-US')}</span>
              <span className="text-muted-foreground">{s.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
