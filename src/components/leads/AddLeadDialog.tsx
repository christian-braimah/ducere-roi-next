'use client'

import { useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { type NewLead } from '@/services/overviewService'
import { useAddLead } from '@/hooks/useApiQueries'
import { ADD_LEAD_STATUSES, ADVISORS, INVESTABLE_ASSETS, LEAD_SOURCES, REFERRAL_SOURCES, type LeadSource } from '@/lib/leadSources'
import { formatDate } from '@/lib/formatDate'
import { reportingToday } from '@/lib/monthRange'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'

const NOT_KNOWN = 'not-known'
const UNASSIGNED = 'unassigned'

// "Not yet marked" reads as "Not reviewed yet" while adding a lead.
const OUTCOME_LABELS: Record<(typeof ADD_LEAD_STATUSES)[number], string> = {
  'Not yet marked': 'Not reviewed yet',
  Qualified: 'Qualified',
  'Became client': 'Became client',
}

function emptyLead(): NewLead {
  return {
    name: '',
    email: '',
    phone: '',
    firstContactDate: reportingToday(),
    source: 'Advisor referral',
    referredBy: '',
    investableAssets: null,
    advisor: null,
    outcome: 'Not yet marked',
    notes: '',
  }
}

// A plain select over fixed options, with labels shown in the trigger.
function OptionSelect({
  id,
  value,
  options,
  onChange,
}: {
  id: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return (
    <Select items={options} value={value} onValueChange={(next) => next != null && onChange(String(next))}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// "Add a lead" for prospects who never used the website form: referrals,
// calls, emails, events. Saving creates the contact in HubSpot, so every
// lead lives in one place. `onAdded` gets the lead's first contact date.
export function AddLeadDialog({ onAdded }: { onAdded: (firstContactDate: string) => void }) {
  const [open, setOpen] = useState(false)
  const [lead, setLead] = useState<NewLead>(emptyLead)
  const [error, setError] = useState<string | null>(null)
  const add = useAddLead()
  const saving = add.isPending

  const set = <K extends keyof NewLead>(key: K, value: NewLead[K]) => setLead((current) => ({ ...current, [key]: value }))
  const isReferral = REFERRAL_SOURCES.includes(lead.source as LeadSource)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!lead.name.trim()) return setError('Enter the lead’s full name.')
    if (!lead.email.trim() && !lead.phone.trim()) return setError('An email or a phone number is required.')
    setError(null)
    try {
      // Refreshes the leads lists, the awaiting count and the Overview's funnel.
      await add.mutateAsync(lead)
      toast.success(`${lead.name.trim()} added to HubSpot, counted in ${formatDate(lead.firstContactDate)}’s month.`)
      onAdded(lead.firstContactDate)
      setOpen(false)
      setLead(emptyLead())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the lead.')
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setError(null)
      }}
    >
      <DialogTrigger
        render={<Button type="button" variant="outline" title="Add a lead that didn't come in through the website form" />}
      >
        <Plus data-icon="inline-start" />
        Add lead
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">Add a lead</DialogTitle>
            <DialogDescription>
              For prospects who reached us by phone, email, introduction or in person. Saved to HubSpot, so every
              lead lives in one place.
            </DialogDescription>
          </DialogHeader>

          <Field>
            <FieldLabel htmlFor="lead-name">Full name</FieldLabel>
            <Input
              id="lead-name"
              autoComplete="off"
              placeholder="First and last name"
              value={lead.name}
              onChange={(e) => set('name', e.target.value)}
            />
          </Field>

          <div className="flex flex-col gap-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="lead-email">Email</FieldLabel>
                <Input id="lead-email" type="email" autoComplete="off" value={lead.email} onChange={(e) => set('email', e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="lead-phone">Phone</FieldLabel>
                <Input id="lead-phone" type="tel" autoComplete="off" value={lead.phone} onChange={(e) => set('phone', e.target.value)} />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">An email or a phone number is required.</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="lead-date">First contact date</FieldLabel>
              <Input
                id="lead-date"
                type="date"
                max={reportingToday()}
                value={lead.firstContactDate}
                onChange={(e) => set('firstContactDate', e.target.value)}
              />
              <FieldDescription>Sets which month the lead counts in</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="lead-source">What brought them to us</FieldLabel>
              <OptionSelect
                id="lead-source"
                value={lead.source}
                options={LEAD_SOURCES.map((s) => ({ value: s, label: s }))}
                onChange={(value) => set('source', value)}
              />
            </Field>
          </div>

          {isReferral ? (
            <Field>
              <FieldLabel htmlFor="lead-referred-by">Referred by</FieldLabel>
              <Input
                id="lead-referred-by"
                placeholder="Name of the advisor, CPA, attorney or client who introduced them"
                value={lead.referredBy}
                onChange={(e) => set('referredBy', e.target.value)}
              />
              <FieldDescription>Shows which referral partners send the best clients</FieldDescription>
            </Field>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="lead-assets">Investable assets, if known</FieldLabel>
              <OptionSelect
                id="lead-assets"
                value={lead.investableAssets ?? NOT_KNOWN}
                options={[{ value: NOT_KNOWN, label: 'Not known yet' }, ...INVESTABLE_ASSETS.map((a) => ({ value: a, label: a }))]}
                onChange={(value) => set('investableAssets', value === NOT_KNOWN ? null : value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="lead-advisor">Advisor</FieldLabel>
              <OptionSelect
                id="lead-advisor"
                value={lead.advisor ?? UNASSIGNED}
                options={[{ value: UNASSIGNED, label: 'Not assigned yet' }, ...ADVISORS.map((a) => ({ value: a.value, label: a.label }))]}
                onChange={(value) => set('advisor', value === UNASSIGNED ? null : value)}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="lead-status">Status</FieldLabel>
            <OptionSelect
              id="lead-status"
              value={lead.outcome}
              options={ADD_LEAD_STATUSES.map((o) => ({ value: o, label: OUTCOME_LABELS[o] }))}
              onChange={(value) => set('outcome', value)}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="lead-notes">Notes, optional</FieldLabel>
            <Textarea id="lead-notes" rows={3} maxLength={2000} value={lead.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>

          {error ? <FieldError>{error}</FieldError> : null}

          <DialogFooter className="-mx-4 -mb-4 mt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Spinner data-icon="inline-start" /> : null}
              Save lead
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
