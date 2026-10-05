'use client'

import { useMemo } from 'react'
import { matchPeriodPreset, periodPresets, type MonthRange } from '@/lib/monthRange'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

// Quick periods (this month, quarters, year to date) beside the date
// picker. Choosing one sets the picker's dates and loads it straight away;
// dates picked by hand show the period they match, or "Select period"
// when they don't match one.
export function PeriodSelect({
  from,
  to,
  onSelect,
  disabled,
}: {
  from: string
  to: string
  onSelect: (range: MonthRange) => void
  disabled?: boolean
}) {
  const presets = useMemo(() => periodPresets(), [])
  const selected = matchPeriodPreset(from, to)?.id ?? null
  const items = presets.map((p) => ({ value: p.id, label: p.label }))

  return (
    <Select
      items={items}
      value={selected}
      disabled={disabled}
      onValueChange={(value) => {
        const preset = presets.find((p) => p.id === value)
        if (preset) onSelect(preset.range)
      }}
    >
      <SelectTrigger size="sm" className="min-w-40 bg-card" aria-label="Period">
        <SelectValue placeholder="Select period" />
      </SelectTrigger>
      <SelectContent>
        {presets.map((preset) => (
          <SelectItem key={preset.id} value={preset.id}>
            {preset.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
