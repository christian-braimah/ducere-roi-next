import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

// One set of tones for icon tiles and status pills, so a colour means the
// same thing everywhere: brand blue for leads, green for good news, amber
// for something to deal with, red for a problem, grey for neutral or data.
export type Tone = 'brand' | 'positive' | 'caution' | 'negative' | 'neutral'

export const TONE_CLASSES: Record<Tone, string> = {
  brand: 'bg-primary/10 text-primary',
  positive: 'bg-positive/10 text-positive',
  caution: 'bg-caution/10 text-caution',
  negative: 'bg-destructive/10 text-destructive',
  neutral: 'bg-muted text-muted-foreground',
}

const SIZES = {
  sm: { tile: 'size-7 rounded-md', icon: 'size-3.5' },
  md: { tile: 'size-9 rounded-lg', icon: 'size-4' },
  lg: { tile: 'size-10 rounded-lg', icon: 'size-5' },
}

// A soft, tinted square with an icon in it (after Remote's to-do and inbox
// items): says at a glance what something is about. Decorative, so hidden
// from screen readers; the text beside it carries the meaning.
export function IconTile({
  icon: Icon,
  tone = 'neutral',
  size = 'md',
  className,
}: {
  icon: LucideIcon
  tone?: Tone
  size?: keyof typeof SIZES
  className?: string
}) {
  return (
    <span
      className={cn('flex shrink-0 items-center justify-center', SIZES[size].tile, TONE_CLASSES[tone], className)}
      aria-hidden
    >
      <Icon className={SIZES[size].icon} />
    </span>
  )
}
