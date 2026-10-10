'use client'

import { useState } from 'react'
import type { MonthLead } from '@/services/overviewService'
import { OUTCOME_REASONS, STILL_IN_PROGRESS, type LeadOutcome } from '@/lib/leadSources'
import { cn } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'

// A lead's status controls, shared by the Leads page and the Overview's
// review modal.

export type SaveOutcome = (lead: MonthLead, outcome: string, reason: string | null) => Promise<void>

// Qualified (or older In conversation) earlier leads show as Still talking.
export const asInProgress = (outcome: string) => (STILL_IN_PROGRESS.includes(outcome) ? 'Still talking' : outcome)

// A row of joined status buttons, the chosen one filled in.
export function StatusButtons({
  options,
  selected,
  disabled,
  label,
  onSelect,
}: {
  options: readonly string[]
  selected: string | null
  disabled: boolean
  label: string
  onSelect: (status: string) => void
}) {
  return (
    // On a phone: a 2×2 grid of 44px buttons; from 640px, one joined row.
    <div
      role="group"
      aria-label={label}
      className="grid w-full grid-cols-2 gap-1.5 sm:inline-flex sm:w-auto sm:gap-0 sm:overflow-hidden sm:rounded-md sm:border"
    >
      {options.map((status) => (
        <button
          key={status}
          type="button"
          aria-pressed={selected === status}
          disabled={disabled}
          onClick={() => onSelect(status)}
          className={cn(
            'min-h-[44px] rounded-md border px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:min-h-0 sm:rounded-none sm:border-0 sm:border-l sm:text-xs sm:first:border-l-0',
            selected === status
              ? 'border-primary bg-primary font-medium text-primary-foreground'
              : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          {status}
        </button>
      ))}
    </div>
  )
}

// A lead's status: buttons, plus a reason picker for statuses that need one
// (the status is saved once its reason is chosen). `shownAs` maps a stored
// status onto these buttons, e.g. Qualified → Still talking for earlier leads.
export function LeadStatus({
  lead,
  options,
  shownAs = (outcome) => outcome,
  onSave,
}: {
  lead: MonthLead
  options: readonly string[]
  shownAs?: (outcome: string) => string
  onSave: SaveOutcome
}) {
  const [pending, setPending] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const current = shownAs(lead.outcome)
  const selected = pending ?? (options.includes(current) ? current : null)
  const reasons = selected ? OUTCOME_REASONS[selected as LeadOutcome] : undefined

  async function save(outcome: string, reason: string | null) {
    setSaving(true)
    try {
      await onSave(lead, outcome, reason)
      setPending(null)
    } catch {
      // onSave has shown the error and put the row back; a pending reason stays open to retry.
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex w-full flex-col items-start gap-2 sm:w-auto">
      <StatusButtons
        options={options}
        selected={selected}
        disabled={saving}
        label={`Status for ${lead.name}`}
        onSelect={(status) => {
          if (status === selected) return
          if (OUTCOME_REASONS[status as LeadOutcome]) setPending(status)
          else save(status, null)
        }}
      />
      {reasons ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Reason</span>
          <Select
            items={reasons.map((r) => ({ value: r, label: r }))}
            value={selected === lead.outcome ? lead.outcomeReason : null}
            disabled={saving}
            onValueChange={(reason) => reason && selected && save(selected, String(reason))}
          >
            <SelectTrigger size="sm" className="min-w-52 bg-card" aria-label={`Reason for ${lead.name}`}>
              <SelectValue placeholder="Choose a reason" />
            </SelectTrigger>
            <SelectContent>
              {reasons.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {pending ? (
            <button type="button" className="underline-offset-4 hover:underline" onClick={() => setPending(null)}>
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}
      {saving ? <Spinner className="size-3" /> : null}
    </div>
  )
}
