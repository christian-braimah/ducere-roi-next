import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

type StatCardProps = {
  label: string
  value: string
  helper?: string
  tone?: 'positive' | 'neutral' | 'warning'
  /** Right-aligned uppercase footer label, e.g. "COMPLETE". */
  status?: string
  /**
   * Renders the Figma "KPI Card" Suppressed state: a dimmed card showing an
   * em dash instead of a value. Use this for metrics we can't actually
   * compute yet (e.g. no backend support) instead of showing a fabricated
   * number. When true, `helper` is shown as the suppression reason
   * (e.g. "Not yet available") and `value` is ignored.
   */
  suppressed?: boolean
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
}: StatCardProps) {
  return (
    <Card
      className={cn(
        'min-h-[108px] gap-1.5 rounded-[3px] px-3.5 py-3 shadow-none ring-0',
        suppressed ? 'bg-muted' : 'bg-card',
      )}
    >
      <p className={cn('text-[13px] font-medium', suppressed ? 'text-muted-foreground/80' : 'text-muted-foreground')}>
        {label}
      </p>
      <p
        className={cn(
          'text-2xl leading-tight font-semibold tracking-tight',
          suppressed ? 'text-muted-foreground/60' : 'text-foreground',
        )}
      >
        {suppressed ? '—' : value}
      </p>
      {helper || status ? (
        <div className="mt-auto flex items-center gap-2">
          {helper ? (
            <span
              className={cn(
                'flex-1 text-[11px] leading-snug font-condensed',
                suppressed ? 'font-sans text-xs text-muted-foreground/80' : toneClass[tone],
              )}
            >
              {helper}
            </span>
          ) : (
            <span />
          )}
          {status ? (
            <span className="shrink-0 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              {status}
            </span>
          ) : null}
        </div>
      ) : null}
    </Card>
  )
}
