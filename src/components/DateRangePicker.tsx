'use client'

import { useState } from 'react'
import { format } from 'date-fns'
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
export function DateRangePicker({ range, onRangeChange, className }: DateRangePickerProps) {
  const [open, setOpen] = useState(false)

  function handleSelect(next: DayPickerRange | undefined) {
    if (!next?.from) return
    const from = next.from
    const to = next.to ?? next.from
    onRangeChange({ from, to })
    if (next.from && next.to) {
      setOpen(false)
    }
  }

  function handleAllTime() {
    onRangeChange({ from: ALL_TIME_START, to: new Date() })
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className={cn('h-9.5 justify-start rounded-[3px] font-normal', className)}
          />
        }
      >
        <CalendarIcon className="text-muted-foreground" />
        {isAllTime(range) ? 'All time' : `${format(range.from, 'MMM d')} – ${format(range.to, 'MMM d, yyyy')}`}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-xs text-muted-foreground">Presets</span>
          <Button
            type="button"
            variant={isAllTime(range) ? 'default' : 'outline'}
            size="sm"
            className="h-7 rounded-[3px] text-xs"
            onClick={handleAllTime}
          >
            All time
          </Button>
        </div>
        <Calendar
          mode="range"
          numberOfMonths={2}
          defaultMonth={range.from}
          selected={{ from: range.from, to: range.to }}
          onSelect={handleSelect}
        />
      </PopoverContent>
    </Popover>
  )
}
