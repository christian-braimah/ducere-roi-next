'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { getOverview, updatePeriod, type Overview } from '@/services/overviewService'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

function num(value: string): number {
  const n = parseFloat(value.replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

type Form = {
  investment: string
  agreedFee: string
  googleAds: string
  linkedin: string
  avgHouseholdAum: string
  feePct: string
  tenureYears: string
  priorClients: string
  changed: string
  next: string
  need: string
}

function formFrom(overview: Overview): Form {
  return {
    investment: String(overview.investment),
    agreedFee: String(overview.agreedFee),
    googleAds: String(overview.mediaSpendBySource.googleAds),
    linkedin: String(overview.mediaSpendBySource.linkedin),
    avgHouseholdAum: String(overview.assumptions.avgHouseholdAum),
    feePct: String(overview.assumptions.feePct),
    tenureYears: String(overview.assumptions.tenureYears),
    priorClients: String(overview.assumptions.priorClients),
    changed: overview.commentary.changed,
    next: overview.commentary.next,
    need: overview.commentary.need,
  }
}

// The month's hand-entered figures — everything the Overview page needs that
// no connected system provides: spend (investment, agency fee, LinkedIn Ads),
// the return model's assumptions, and the monthly commentary. Saved against
// the chosen month (a "period"); Overview reads them back. Google Ads spend
// is read from BigQuery when it's configured, so it's only editable here as
// a fallback. Anchored at #monthly-inputs so Overview can link straight here.
export function MonthlyInputs({ idToken, projectId }: { idToken: string; projectId: string }) {
  const [overview, setOverview] = useState<Overview | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [linkedinPaste, setLinkedinPaste] = useState('metric,value\nspend,0')

  const load = useCallback(
    async (periodId?: string) => {
      try {
        const data = await getOverview(idToken, projectId, periodId)
        setOverview(data)
        setForm(formFrom(data))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to load monthly inputs')
      }
    },
    [idToken, projectId],
  )

  useEffect(() => {
    load()
  }, [load])

  if (!overview || !form) {
    return (
      <Card id="monthly-inputs">
        <CardHeader>
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </CardContent>
      </Card>
    )
  }

  const current = overview
  const locked = current.period.locked
  const fromBigQuery = current.googleAdsSpendSource === 'bigquery'
  const set = (key: keyof Form) => (event: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, [key]: event.target.value } : f))

  async function save(data: Parameters<typeof updatePeriod>[3]) {
    setSaving(true)
    try {
      await updatePeriod(idToken, projectId, current.period.id, data)
      await load(current.period.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save')
    } finally {
      setSaving(false)
    }
  }

  // Sends only the LinkedIn figure; the period is merge-saved, so a stored
  // manual Google Ads figure is never overwritten (or replaced with the
  // BigQuery-sourced one shown here).
  const saveLinkedinSpend = (linkedin: number) => save({ mediaSpend: { linkedin } })

  function applyLinkedinPaste() {
    const spendLine = linkedinPaste
      .split(/\r?\n/)
      .map((line) => line.split(','))
      .find(([key]) => key?.trim().toLowerCase() === 'spend')
    if (!spendLine) {
      toast.error('No "spend" row found. Expected columns: metric, value.')
      return
    }
    const spend = num(spendLine[1] || '0')
    setForm((f) => (f ? { ...f, linkedin: String(spend) } : f))
    saveLinkedinSpend(spend)
  }

  const assumptions = () => ({
    avgHouseholdAum: num(form.avgHouseholdAum),
    feePct: num(form.feePct),
    tenureYears: num(form.tenureYears),
    priorClients: num(form.priorClients),
  })

  return (
    <Card id="monthly-inputs" className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Monthly inputs
          {saving ? <Spinner /> : null}
        </CardTitle>
        <CardDescription>
          Figures no connected system provides, saved against the month you pick. The Overview page reads them.
        </CardDescription>
        <CardAction>
          <Select
            items={current.periods.map((p) => ({ label: p.label, value: p.id }))}
            value={current.period.id}
            onValueChange={(value) => value && load(value)}
          >
            <SelectTrigger className="min-w-40" aria-label="Month to edit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {current.periods.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-6">
        {locked ? (
          <Alert>
            <Lock />
            <AlertTitle>{current.period.label} is closed</AlertTitle>
            <AlertDescription>Restate the month on the Overview page to change these figures.</AlertDescription>
          </Alert>
        ) : null}

        <FieldSet disabled={locked}>
          <FieldLegend>Spend</FieldLegend>
          <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="inputs-investment">Total investment</FieldLabel>
              <Input
                id="inputs-investment"
                inputMode="numeric"
                value={form.investment}
                onChange={set('investment')}
                onBlur={() => save({ investment: num(form.investment) })}
              />
              <FieldDescription>Agency fee plus all media, all in.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="inputs-agreed-fee">Agreed agency fee</FieldLabel>
              <Input
                id="inputs-agreed-fee"
                inputMode="numeric"
                value={form.agreedFee}
                onChange={set('agreedFee')}
                onBlur={() => save({ agreedFee: num(form.agreedFee) })}
              />
              <FieldDescription>Used to check media against budget.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="inputs-google-ads">Google Ads spend</FieldLabel>
              {fromBigQuery ? (
                <>
                  <div className="flex h-8 items-center gap-2">
                    <span className="font-medium tabular-nums">{currency.format(current.mediaSpendBySource.googleAds)}</span>
                    <Badge variant="secondary">From BigQuery</Badge>
                  </div>
                  <FieldDescription>Read automatically for this month.</FieldDescription>
                </>
              ) : (
                <>
                  <Input
                    id="inputs-google-ads"
                    inputMode="numeric"
                    value={form.googleAds}
                    onChange={set('googleAds')}
                    onBlur={() => save({ mediaSpend: { googleAds: num(form.googleAds) } })}
                  />
                  <FieldDescription>BigQuery isn&apos;t configured, so enter it by hand.</FieldDescription>
                </>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="inputs-linkedin">LinkedIn Ads spend</FieldLabel>
              <Input
                id="inputs-linkedin"
                inputMode="numeric"
                value={form.linkedin}
                onChange={set('linkedin')}
                onBlur={() => saveLinkedinSpend(num(form.linkedin))}
              />
              <FieldDescription>No LinkedIn API access yet, so this is entered by hand.</FieldDescription>
            </Field>
          </FieldGroup>

          <Collapsible>
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group w-fit" />}>
              Paste from a LinkedIn Ads export
              <ChevronDown data-icon="inline-end" className="transition-transform group-data-[panel-open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 flex flex-col gap-2">
              <Textarea
                aria-label="LinkedIn Ads export"
                spellCheck={false}
                value={linkedinPaste}
                onChange={(e) => setLinkedinPaste(e.target.value)}
              />
              <Button variant="outline" size="sm" className="w-fit" onClick={applyLinkedinPaste}>
                Use the spend from this export
              </Button>
            </CollapsibleContent>
          </Collapsible>
        </FieldSet>

        <FieldSet disabled={locked}>
          <FieldLegend>Return assumptions</FieldLegend>
          <FieldDescription>
            The modelled return on Overview multiplies clients won by these figures. They are estimates, not booked
            revenue.
          </FieldDescription>
          <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="inputs-aum">Average new household assets</FieldLabel>
              <Input
                id="inputs-aum"
                inputMode="numeric"
                value={form.avgHouseholdAum}
                onChange={set('avgHouseholdAum')}
                onBlur={() => save({ assumptions: assumptions() })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="inputs-fee">Advisory fee, percent</FieldLabel>
              <Input
                id="inputs-fee"
                inputMode="decimal"
                value={form.feePct}
                onChange={set('feePct')}
                onBlur={() => save({ assumptions: assumptions() })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="inputs-tenure">Expected tenure, years</FieldLabel>
              <Input
                id="inputs-tenure"
                inputMode="numeric"
                value={form.tenureYears}
                onChange={set('tenureYears')}
                onBlur={() => save({ assumptions: assumptions() })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="inputs-prior">Households before tracking began</FieldLabel>
              <Input
                id="inputs-prior"
                inputMode="numeric"
                value={form.priorClients}
                onChange={set('priorClients')}
                onBlur={() => save({ assumptions: assumptions() })}
              />
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet disabled={locked}>
          <FieldLegend>Commentary</FieldLegend>
          <FieldDescription>Shown at the bottom of the Overview page for this month.</FieldDescription>
          <FieldGroup className="grid gap-4 md:grid-cols-3">
            {(
              [
                ['changed', 'What changed'],
                ['next', 'What we are doing next'],
                ['need', 'What we need from you'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key}>
                <FieldLabel htmlFor={`inputs-commentary-${key}`}>{label}</FieldLabel>
                <Textarea
                  id={`inputs-commentary-${key}`}
                  value={form[key]}
                  onChange={set(key)}
                  onBlur={() =>
                    save({ commentary: { changed: form.changed, next: form.next, need: form.need } })
                  }
                />
              </Field>
            ))}
          </FieldGroup>
        </FieldSet>
      </CardContent>
    </Card>
  )
}
