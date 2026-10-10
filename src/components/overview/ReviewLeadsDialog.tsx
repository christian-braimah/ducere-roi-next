'use client'

import { StatusPill } from '@/components/StatusPill'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, CircleCheck } from 'lucide-react'
import { toast } from 'sonner'
import type { MonthLead } from '@/services/overviewService'
import { useSetLeadOutcome } from '@/hooks/useApiQueries'
import { IN_PROGRESS_STATUSES, NEW_LEAD_STATUSES } from '@/lib/leadSources'
import { STALE_AFTER_DAYS } from '@/lib/alerts'
import { snapshotOf } from '@/lib/leadOutcomeRevert'
import { formatDate } from '@/lib/formatDate'
import { cn } from '@/lib/utils'
import { asInProgress, LeadStatus } from '@/components/leads/LeadStatus'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export type ReviewKind = 'awaiting' | 'stale'

const DAY_MS = 86_400_000

// "Qualified · no update in 34 days" for a lead that's gone quiet.
function quietFor(lead: MonthLead): string {
  const status = asInProgress(lead.outcome)
  if (!lead.outcomeUpdatedAt) return `${status} · never updated`
  const days = Math.floor((Date.now() - Date.parse(lead.outcomeUpdatedAt)) / DAY_MS)
  return `${status} · no update in ${days} days`
}

// The Leads page for the lead's month, scrolled to the lead.
const leadHref = (lead: MonthLead) => `/leads?month=${(lead.createdAt ?? '').slice(0, 7)}#lead-${lead.id}`

// Works through the leads behind a close-checklist count without leaving the
// Overview. Mount it afresh each time it opens (a new `key`). Each lead's
// status is set in its row and saved straight away (counts elsewhere
// refresh), and a marked row collapses to its new status with an Undo. The
// list is the one the dialog opened with, so marked leads stay visible until
// it's closed.
export function ReviewLeadsDialog({
  open,
  onOpenChange,
  kind,
  leads,
  monthKey,
  monthLabel,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: ReviewKind
  leads: MonthLead[]
  monthKey: string
  monthLabel: string
}) {
  // The rows as the dialog opened (it's mounted afresh each time it opens),
  // and the status each was given here.
  const [rows] = useState<MonthLead[]>(leads)
  const [marked, setMarked] = useState<Record<string, string>>({})
  const [undoing, setUndoing] = useState<string | null>(null)
  const setOutcome = useSetLeadOutcome()
  const listRef = useRef<HTMLUListElement>(null)

  async function save(lead: MonthLead, outcome: string, reason: string | null) {
    try {
      await setOutcome.mutateAsync({ lead, outcome, reason })
      setMarked((current) => ({ ...current, [lead.id]: outcome }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save the status')
      throw err
    }
  }

  // Puts the lead back exactly as it was when the dialog opened: its status,
  // reason and original "last updated" time (`lead` is the row as it was then).
  // Saving the old status as a new change would stamp it as updated now, and
  // a stale lead would drop off the checklist and Alerts.
  async function undo(lead: MonthLead) {
    setUndoing(lead.id)
    try {
      const { outcome, reason, outcomeUpdatedAt, outcomeUpdatedBy } = snapshotOf(lead)
      await setOutcome.mutateAsync({ lead, outcome, reason, revert: { outcomeUpdatedAt, outcomeUpdatedBy } })
      setMarked((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== lead.id)))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to undo')
    } finally {
      setUndoing(null)
    }
  }

  const done = rows.filter((lead) => marked[lead.id]).length
  const allDone = rows.length > 0 && done === rows.length
  const month = monthLabel.split(' ')[0]
  const copy =
    kind === 'awaiting'
      ? {
          title: `Review ${month} leads`,
          description: `${rows.length} ${rows.length === 1 ? 'lead is' : 'leads are'} awaiting review. Each status saves as soon as you pick it.`,
          progress: 'reviewed',
          pageHref: `/leads?month=${monthKey}&new.status=${encodeURIComponent('Not yet marked')}`,
        }
      : {
          title: 'Update earlier leads',
          description: `${rows.length} ${rows.length === 1 ? 'lead has' : 'leads have'} had no status change in ${STALE_AFTER_DAYS} days. Confirm where each one stands.`,
          progress: 'updated',
          pageHref: `/leads?month=${monthKey}`,
        }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto sm:max-w-2xl"
        // Start on the first lead's status buttons, not its Open link (Enter would leave the page).
        initialFocus={() => listRef.current?.querySelector<HTMLElement>('[role="group"] button') ?? true}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
          {/* One dot per lead, filled in as each is done. */}
          <div className="flex flex-wrap gap-1.5 pt-1" aria-hidden>
            {rows.map((lead) => (
              <span
                key={lead.id}
                className={cn('size-2 rounded-full', marked[lead.id] ? 'bg-positive' : 'bg-muted-foreground/25')}
              />
            ))}
          </div>
        </DialogHeader>

        {allDone ? (
          <p className="flex items-center gap-2 rounded-lg bg-positive/10 px-3 py-2 text-sm text-positive">
            <CircleCheck className="size-4" aria-hidden /> All done. Close this to see the checklist update.
          </p>
        ) : null}

        <ul ref={listRef} className="flex flex-col divide-y rounded-lg border">
          {rows.map((lead) => {
            const outcome = marked[lead.id]
            if (outcome) {
              return (
                <li key={lead.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <CircleCheck className="size-4 shrink-0 text-positive" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">{lead.name}</span>
                  <StatusPill tone={outcome === 'Became client' || outcome === 'Qualified' || outcome === 'Still talking' ? 'positive' : 'neutral'}>
                    {kind === 'stale' ? asInProgress(outcome) : outcome}
                  </StatusPill>
                  <Button variant="ghost" size="xs" disabled={undoing === lead.id} onClick={() => undo(lead)}>
                    Undo
                  </Button>
                </li>
              )
            }
            return (
              <li key={lead.id} className="flex flex-col gap-3 px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="font-medium">{lead.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[
                        lead.email ?? lead.phone,
                        `Arrived ${formatDate(lead.createdAt)}`,
                        lead.origin.cameInThrough,
                        lead.origin.trafficSource,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {kind === 'stale' ? <span className="text-xs text-caution">{quietFor(lead)}</span> : null}
                  </div>
                  <Button variant="ghost" size="xs" nativeButton={false} render={<Link href={leadHref(lead)} />}>
                    Open
                    <ArrowUpRight data-icon="inline-end" />
                  </Button>
                </div>
                {kind === 'awaiting' ? (
                  <LeadStatus lead={lead} options={NEW_LEAD_STATUSES} onSave={save} />
                ) : (
                  // Nothing pre-selected: confirming "Still talking" is itself the update
                  // (a selected button can't be clicked again). The current status is
                  // in the line above.
                  <LeadStatus lead={lead} options={IN_PROGRESS_STATUSES} shownAs={() => ''} onSave={save} />
                )}
              </li>
            )
          })}
        </ul>

        <DialogFooter className="items-center sm:justify-between">
          <span className="text-sm text-muted-foreground tabular-nums">
            {done} of {rows.length} {copy.progress}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" nativeButton={false} render={<Link href={copy.pageHref} />}>
              Open Leads page
            </Button>
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
