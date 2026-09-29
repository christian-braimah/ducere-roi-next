import { Badge } from '@/components/ui/badge'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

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
    <Card size="sm">
      {/* flex-1 + justify-between keeps values aligned across a row when a
          label wraps to two lines. */}
      <CardHeader className="flex flex-1 flex-col justify-between">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={cn('text-2xl font-semibold tabular-nums', suppressed && 'text-muted-foreground')}>
          {suppressed ? '—' : value}
        </CardTitle>
      </CardHeader>
      {helper || status ? (
        <CardFooter className="gap-2 text-xs">
          {helper ? (
            <span className={cn('flex-1', suppressed ? 'text-muted-foreground' : toneClass[tone])}>{helper}</span>
          ) : (
            <span className="flex-1" />
          )}
          {status ? <Badge variant="outline">{status}</Badge> : null}
        </CardFooter>
      ) : null}
    </Card>
  )
}
