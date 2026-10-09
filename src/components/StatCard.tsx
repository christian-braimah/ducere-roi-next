import type { MetricChange } from '@/lib/aiOverview/types'
import { StatusPill } from '@/components/StatusPill'
import { ChangeBadge } from '@/components/overview/ChangeBadge'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'
import { IconTile, type Tone } from '@/components/IconTile'

type StatCardProps = {
  label: string
  value: string
  helper?: string
  tone?: 'positive' | 'neutral' | 'warning'
  /** Footer status label, e.g. "Complete". */
  status?: string
  /**
   * Suppressed state: shows an em dash instead of a value. Use this for
   * metrics we can't actually compute yet (e.g. no backend support) instead
   * of showing a fabricated number. When true, `helper` is shown as the
   * suppression reason (e.g. "Not yet available") and `value` is ignored.
   */
  suppressed?: boolean
  /** Change against the previous period. Omitted when there is nothing to compare. */
  change?: MetricChange | null
  /** What `change` is measured against, shown beside it, e.g. "vs Q2 2026". */
  comparedWith?: string | null
  /** An icon tile beside the label (see IconTile), saying what the figure is about. */
  icon?: LucideIcon
  iconTone?: Tone
}

const toneClass: Record<NonNullable<StatCardProps['tone']>, string> = {
  positive: 'text-positive',
  warning: 'text-caution',
  neutral: 'text-muted-foreground',
}

export default function StatCard({
  label,
  value,
  helper,
  tone = 'neutral',
  status,
  suppressed = false,
  change,
  comparedWith,
  icon,
  iconTone = 'neutral',
}: StatCardProps) {
  return (
    <Card size="sm">
      {/* flex-1 + justify-between keeps values aligned across a row when a
          label wraps to two lines. */}
      <CardHeader className="flex flex-1 flex-col justify-between">
        {icon ? (
          <div className="flex items-center gap-2">
            <IconTile icon={icon} tone={iconTone} size="sm" />
            <CardDescription>{label}</CardDescription>
          </div>
        ) : (
          <CardDescription>{label}</CardDescription>
        )}
        {/* The figure is the point of the card: sized explicitly for small
            cards too, since CardTitle shrinks to text-sm there. */}
        <CardTitle
          className={cn(
            'text-2xl font-semibold tracking-tight tabular-nums group-data-[size=sm]/card:text-2xl',
            suppressed && 'text-muted-foreground',
          )}
        >
          {suppressed ? '—' : value}
        </CardTitle>
      </CardHeader>
      {helper || status || change ? (
        <CardFooter className="gap-2 text-xs">
          {helper ? (
            <span className={cn('flex-1', suppressed ? 'text-muted-foreground' : toneClass[tone])}>{helper}</span>
          ) : (
            <span className="flex-1" />
          )}
          {change ? (
            <span className="flex shrink-0 items-center gap-1.5">
              <ChangeBadge change={change} />
              {comparedWith ? <span className="whitespace-nowrap text-muted-foreground">{comparedWith}</span> : null}
            </span>
          ) : null}
          {status ? <StatusPill>{status}</StatusPill> : null}
        </CardFooter>
      ) : null}
    </Card>
  )
}
