'use client'

import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export type ChartView = 'bar' | 'line'

// Secondary chart settings (bars or a line) behind a "⋯" button, so a card
// header holds only its title and the metric tabs.
export function ChartOptionsMenu({
  view,
  onViewChange,
  label = 'Chart options',
}: {
  view: ChartView
  onViewChange: (view: ChartView) => void
  label?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={label} title={label} />}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show as</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={view} onValueChange={(value) => onViewChange(value as ChartView)}>
            <DropdownMenuRadioItem value="bar">Bars</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="line">Line</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
