import type { MetricChange } from '@/lib/aiOverview/types'
import { StatusPill } from '@/components/StatusPill'
import { ChangeBadge } from '@/components/overview/ChangeBadge'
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
  /**
   * Why there's no change badge, shown quietly in its place. Pass it only
   * when a comparison was expected and definitively isn't available (e.g.
   * the previous period failed to load), never while it's still loading or
   * where the comparison is left out on purpose.
   */
  noComparison?: string | null
  /** What `change` is measured against, shown beside it, e.g. "vs Q2 2026". */
  comparedWith?: string | null
  /** An icon tile beside the label (see IconTile), saying what the figure is about. */
  icon?: LucideIcon
  iconTone?: Tone
  /** A word, not a figure (e.g. a city): set smaller, so it doesn't wrap and stretch its row. */
  textValue?: boolean
  /** 'filled' inside a section card (a soft fill, no border); 'card' on the page background. */
  variant?: 'card' | 'filled'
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
  variant = 'card',
  textValue = false,
  noComparison,
}: StatCardProps) {
  // A flat tile (after Remote): white with a faint border on the page, or a
  // soft fill inside a section card, never a bordered card inside a card. Label, value, then the note and change: always in that order from
  // the top, so values line up across a row whatever wraps below them.
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-xl p-4',
        variant === 'filled' ? 'bg-muted/50' : 'bg-card ring-1 ring-foreground/10',
      )}
    >
      <div className="flex min-h-7 items-center gap-2">
        {icon ? <IconTile icon={icon} tone={iconTone} size="sm" /> : null}
        <span className="text-sm text-muted-foreground">{label}</span>
        {status ? <StatusPill className="ml-auto">{status}</StatusPill> : null}
      </div>
      {/* The figure is the point of the tile. */}
      <p
        className={cn(
          textValue ? 'truncate text-base font-semibold sm:text-lg' : 'text-xl font-semibold tracking-tight tabular-nums break-words sm:text-2xl',
          suppressed && 'text-muted-foreground',
        )}
        title={textValue && !suppressed ? value : undefined}
      >
        {suppressed ? '—' : value}
      </p>
      {helper || change || (noComparison && !change) ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {change ? (
            <span className="flex items-center gap-1.5">
              <ChangeBadge change={change} />
              {comparedWith ? <span className="whitespace-nowrap text-muted-foreground">{comparedWith}</span> : null}
            </span>
          ) : noComparison ? (
            <span className="text-muted-foreground">{noComparison}</span>
          ) : null}
          {helper ? <span className={cn(suppressed ? 'text-muted-foreground' : toneClass[tone])}>{helper}</span> : null}
        </div>
      ) : null}
    </div>
  )
}
