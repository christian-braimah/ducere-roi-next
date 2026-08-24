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
        {format(range.from, 'MMM d')} &ndash; {format(range.to, 'MMM d, yyyy')}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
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
