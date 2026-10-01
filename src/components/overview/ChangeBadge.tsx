import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import type { MetricChange } from '@/lib/aiOverview/types'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

// Colour follows whether the change is good news, not its direction — a
// falling cost per lead is green. Neutral metrics (spend) stay uncoloured.
export function ChangeBadge({ change, className }: { change: MetricChange | null; className?: string }) {
  if (!change) {
    return (
      <Badge variant="outline" className={cn('text-muted-foreground', className)}>
        No comparison
      </Badge>
    )
  }
  const Icon = change.direction === 'up' ? ArrowUpRight : change.direction === 'down' ? ArrowDownRight : ArrowRight
  return (
    <Badge
      variant="outline"
      className={cn(
        'tabular-nums',
        change.good === true && 'border-positive/30 text-positive',
        change.good === false && 'border-destructive/30 text-destructive',
        className,
      )}
    >
      <Icon data-icon="inline-start" />
      {change.direction === 'flat' ? 'No change' : change.display}
    </Badge>
  )
}
