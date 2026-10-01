'use client'

import type { ReactElement, ReactNode } from 'react'
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { cn } from '@/lib/utils'

// A preview card that opens on hover, follows the cursor, and closes the
// moment the pointer leaves the trigger. Built on Base UI's tooltip rather
// than the hover card: the tooltip can track the cursor (trackCursorAxis)
// and not stay open to be hovered itself (disableHoverablePopup), which the
// hover card can't. `trigger` is the element hovered, e.g. an <a>.
export function CursorPreviewCard({
  trigger,
  children,
  content,
  onOpenChange,
  className,
}: {
  trigger: ReactElement
  /** The trigger's contents. */
  children: ReactNode
  /** The card's contents. */
  content: ReactNode
  onOpenChange?: (open: boolean) => void
  className?: string
}) {
  return (
    <TooltipPrimitive.Root trackCursorAxis="both" disableHoverablePopup onOpenChange={onOpenChange}>
      <TooltipPrimitive.Trigger delay={120} closeDelay={0} render={trigger}>
        {children}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner side="bottom" align="start" sideOffset={16} collisionPadding={12} className="isolate z-50">
          <TooltipPrimitive.Popup
            className={cn(
              'pointer-events-none z-50 w-80 origin-(--transform-origin) rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
              className,
            )}
          >
            {content}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
