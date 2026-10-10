import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { TONE_CLASSES, type Tone } from './IconTile'

const DOTS: Record<Tone, string> = {
  brand: 'bg-primary',
  positive: 'bg-positive',
  caution: 'bg-caution',
  negative: 'bg-destructive',
  neutral: 'bg-muted-foreground',
}

// A soft status label: tinted background, no border (after Remote). The
// optional dot suits live states ("GA4: live").
export function StatusPill({
  tone = 'neutral',
  dot = false,
  className,
  title,
  children,
}: {
  tone?: Tone
  dot?: boolean
  className?: string
  title?: string
  children: ReactNode
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot ? <span className={cn('size-1.5 rounded-full', DOTS[tone])} aria-hidden /> : null}
      {children}
    </span>
  )
}
