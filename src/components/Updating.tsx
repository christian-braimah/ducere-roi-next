import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// Wraps figures still showing the previous period while the chosen one loads
// (TanStack Query's placeholderData): dimmed, marked busy, and inert, so
// nothing in it (a Close or Save button, a review link) can act on the
// period that is on its way out.
export function Updating({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn('transition-opacity duration-200', active && 'pointer-events-none opacity-50', className)}
      aria-busy={active || undefined}
      inert={active || undefined}
    >
      {children}
    </div>
  )
}
