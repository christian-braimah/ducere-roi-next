'use client'

import { useMemo, type ReactNode } from 'react'
import { CalendarRange } from 'lucide-react'
import { DateRangePicker } from '@/components/DateRangePicker'
import { PeriodSelect } from '@/components/PeriodSelect'
import { formatDate } from '@/lib/formatDate'
import type { MonthRange } from '@/lib/monthRange'
import { cn } from '@/lib/utils'

// 'yyyy-mm-dd' as a local calendar day (not UTC midnight, which is the
// evening before west of London), and back.
function toLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

function toIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// The one period control for every date-range page: quick periods, and a
// calendar for any other range. Both apply as soon as they're chosen (a
// quick period at once, the calendar once its end date is picked), so
// there's no separate Apply step.
export function PeriodPicker({
  range,
  onChange,
  disabled,
  className,
}: {
  /** The range shown (and applied). */
  range: MonthRange
  onChange: (next: MonthRange) => void
  disabled?: boolean
  className?: string
}) {
  const dates = useMemo(() => ({ from: toLocalDate(range.from), to: toLocalDate(range.to) }), [range.from, range.to])
  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-2', className)} role="group" aria-label="Period">
      <PeriodSelect from={range.from} to={range.to} onSelect={onChange} disabled={disabled} />
      <DateRangePicker
        range={dates}
        onRangeChange={(next) => onChange({ from: toIsoDate(next.from), to: toIsoDate(next.to) })}
        disabled={disabled}
      />
    </div>
  )
}

// "Apr 01 2026 – Sep 30 2026", for a range given as ISO dates.
export function rangeText(range: MonthRange): string {
  return `${formatDate(range.from)} – ${formatDate(range.to)}`
}

// The selected period as a chip under the page title, e.g.
// "Apr 01 2026 – Sep 30 2026 · vs Q4 2025 – Q1 2026", so what every figure
// on the page covers is stated once, up top.
export function PeriodChip({ children, comparedWith }: { children: ReactNode; comparedWith?: string | null }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-xs text-muted-foreground ring-1 ring-foreground/10">
      <CalendarRange className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        <span className="sr-only">Showing </span>
        <span className="font-medium text-foreground">{children}</span>
        {comparedWith ? <span> · {comparedWith}</span> : null}
      </span>
    </span>
  )
}
