'use client'

import { formatDate } from '@/lib/formatDate'
import { useState } from 'react'
import { CalendarIcon } from 'lucide-react'
import type { DateRange as DayPickerRange } from 'react-day-picker'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export type DateRangeValue = {
  from: Date
  to: Date
}

type DateRangePickerProps = {
  range: DateRangeValue
  onRangeChange: (range: DateRangeValue) => void
  className?: string
  /** While a range loads: the calendar can't be opened. */
  disabled?: boolean
}

// Floor for the "All time" preset. NOT an arbitrary round date: the GA4
// Data API hard-rejects any startDate before 2015-08-14 ("INVALID_ARGUMENT:
// start_date = ... must be greater than 2015-08-13"), so this is pinned to
// GA4's actual earliest allowed date rather than something further back.
// HubSpot and Google Ads/BigQuery have no such floor, so this same value
// works for them too as "before any real data existed."
const ALL_TIME_START = new Date(2015, 7, 14)

function isAllTime(range: DateRangeValue): boolean {
  return range.from.getTime() === ALL_TIME_START.getTime()
}

// Reusable shadcn date-range picker: a Popover trigger showing the current
// range as text, with a range-mode Calendar as its content. This is the
// only date picker allowed anywhere in this app — per standing project
// convention, native `<input type="date">` fields are never used, shadcn's
// Popover + Calendar recipe is used instead. Works in terms of `Date`
// objects; callers that persist dates as ISO strings (e.g. the metrics
// API's `from`/`to` query params) convert at the edge.
export function DateRangePicker({ range, onRangeChange, className, disabled }: DateRangePickerProps) {
  const [open, setOpen] = useState(false)
  // The first day clicked since opening; the second click completes the
  // range, which is passed on (and the popover closes). Until then the
  // range already chosen stays as it is.
  const [start, setStart] = useState<Date | null>(null)

  function handleOpenChange(next: boolean) {
    setOpen(next)
    setStart(null)
  }

  function handleSelect(_next: DayPickerRange | undefined, day: Date) {
    if (!start) {
      setStart(day)
      return
    }
    const [from, to] = day < start ? [day, start] : [start, day]
    onRangeChange({ from, to })
    handleOpenChange(false)
  }

  function handleAllTime() {
    onRangeChange({ from: ALL_TIME_START, to: new Date() })
    handleOpenChange(false)
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            className={cn('justify-start bg-card font-normal shadow-none', className)}
          />
        }
      >
        <CalendarIcon className="text-muted-foreground" />
        {isAllTime(range) ? 'All time' : `${formatDate(range.from)} – ${formatDate(range.to)}`}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {start ? `From ${formatDate(start)}: now pick the end date` : 'Pick a start date, then an end date'}
          </span>
          <Button
            type="button"
            variant={isAllTime(range) ? 'default' : 'outline'}
            size="sm"
            onClick={handleAllTime}
          >
            All time
          </Button>
        </div>
        <Calendar
          mode="range"
          numberOfMonths={2}
          defaultMonth={range.from}
          selected={start ? { from: start, to: undefined } : { from: range.from, to: range.to }}
          onSelect={handleSelect}
        />
      </PopoverContent>
    </Popover>
  )
}
