import { Lock } from 'lucide-react'
import { StatusPill } from '@/components/StatusPill'
import type { PortalRecord } from '@/services/overviewService'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// A status from a lead's Ducere Portal record (the Warehouse Sync of Ducere's
// client system), shown in place of the status controls: it can't be changed
// here. Says whether the portal's tags confirm it or it rests on HubSpot's
// Lifecycle Stage alone, with the Ducere tags underneath.
export function WarehouseStatus({ portal }: { portal: PortalRecord }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-col items-start gap-0.5">
        <StatusPill tone={portal.status === 'Client' ? 'positive' : 'brand'}>{portal.status}</StatusPill>
        <Tooltip>
          <TooltipTrigger
            render={<span />}
            className="inline-flex cursor-help items-center gap-1 text-xs text-muted-foreground underline decoration-muted-foreground/50 decoration-dotted underline-offset-4"
          >
            <Lock className="size-3" aria-hidden />
            {portal.statusFrom === 'portal' ? 'From Ducere Portal' : 'From HubSpot Lifecycle'}
          </TooltipTrigger>
          <TooltipContent>
            {portal.statusFrom === 'portal'
              ? 'Data from Ducere Portal client status and tags'
              : 'Data from HubSpot Lifecycle Stage'}
          </TooltipContent>
        </Tooltip>
      </div>
      {portal.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1" aria-label="Ducere tags">
          {portal.tags.map((tag) => (
            <StatusPill key={tag} className="font-normal">
              {tag}
            </StatusPill>
          ))}
        </div>
      ) : null}
    </div>
  )
}
