'use client'

import { formatDate, formatDateTime } from '@/lib/formatDate'
import { useCallback, useState } from 'react'
import { ArrowDownRight, ArrowRight, ArrowUpRight, CircleAlert, Pencil, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys, useAiOverviewQuery } from '@/hooks/useApiQueries'
import {
  getAiOverview,
  regenerateAiOverview,
  saveOverviewNotes,
  type AiOverview,
  type OverviewGranularity,
} from '@/services/aiOverviewService'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { QuarterComparison } from './QuarterComparison'
import { shownInOverview } from '@/lib/aiOverview/groups'
import { Textarea } from '@/components/ui/textarea'
import type { MetricChange } from '@/lib/aiOverview/types'
import { cn } from '@/lib/utils'

function AiOverviewSkeleton() {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-xl" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-56" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Skeleton className="h-5 w-2/3" />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

// The Overview page's AI-written summary: on the quarter tab, of the year's
// quarters, with the code-computed comparison table right below it so every
// sentence can be checked against the figures it came from; on the month
// tab (granularity 'month'), of the latest month against the one before,
// above the month's own cards. Loaded once per
// project/year rather than after every field save on the page — the server
// regenerates when inputs change, so edits show up on the next visit or via
// Regenerate, without calling the model on every blur.
export function AiOverviewSection({
  idToken,
  projectId,
  year,
  granularity = 'quarter',
  focus,
  show = 'all',
  children,
  aside,
}: {
  idToken: string
  projectId: string
  year: number
  granularity?: OverviewGranularity
  /** A month ('2026-09') or quarter ('2026-Q3') to describe instead of the latest. */
  focus?: string
  /** 'table' shows only the quarter table (no AI card). */
  show?: 'all' | 'table'
  /** Shown between the AI card and the quarter table. */
  children?: React.ReactNode
  /** The AI card's right-hand column (see AiOverviewCard). */
  aside?: React.ReactNode
}) {
  // Cached per period (see hooks/useApiQueries.ts), so switching back to a
  // period shows its overview at once.
  const queryClient = useQueryClient()
  const query = useAiOverviewQuery(year, granularity, focus)
  const overview = query.data ?? null
  const error = query.error ? query.error.message || 'Unable to load the AI overview' : null
  const [regenerating, setRegenerating] = useState(false)

  const handleRegenerate = useCallback(async () => {
    setRegenerating(true)
    try {
      queryClient.setQueryData(
        queryKeys.aiOverview(projectId, granularity, year, focus),
        await regenerateAiOverview(idToken, projectId, year, granularity, focus),
      )
      toast.success('AI overview regenerated')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to regenerate the AI overview')
    } finally {
      setRegenerating(false)
    }
  }, [queryClient, idToken, projectId, year, granularity, focus])

  // Saving notes changes the overview's inputs, so fetching it again
  // regenerates the narrative with them (no Regenerate cooldown involved).
  const handleSaveNotes = useCallback(
    async (quarter: string, notes: string) => {
      await saveOverviewNotes(idToken, projectId, quarter, notes)
      setRegenerating(true)
      try {
        queryClient.setQueryData(
          queryKeys.aiOverview(projectId, granularity, year, focus),
          await getAiOverview(idToken, projectId, year, granularity, focus),
        )
        toast.success('Notes saved; overview updated')
      } finally {
        setRegenerating(false)
      }
    },
    [queryClient, idToken, projectId, year, granularity, focus],
  )

  // Without the AI card (loading or failed), the side column stands on its own.
  const asideAlone = aside ? (
    <Card>
      <CardContent>{aside}</CardContent>
    </Card>
  ) : null
  const card = error ? (
    <>
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>Unable to load the AI overview</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
      {asideAlone}
    </>
  ) : !overview ? (
    <>
      <AiOverviewSkeleton />
      {asideAlone}
    </>
  ) : (
    <AiOverviewCard
      overview={overview}
      regenerating={regenerating}
      onRegenerate={handleRegenerate}
      onSaveNotes={handleSaveNotes}
      aside={aside}
    />
  )

  // The sections in between never wait on the AI.
  return (
    <>
      {show === 'all' ? card : null}
      {children}
      {granularity === 'quarter' && overview ? <QuarterComparison facts={overview.facts} /> : null}
    </>
  )
}

// The team's context for the quarter: things the figures can't show (a
// paused campaign, new website pages) that the AI may use as explanations.
function TeamNotes({
  quarterKey,
  quarterLabel,
  saved,
  busy,
  onSave,
}: {
  quarterKey: string
  quarterLabel: string
  saved: string
  busy: boolean
  onSave: (quarter: string, notes: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    setSaving(true)
    try {
      await onSave(quarterKey, draft)
      setOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save the notes')
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <p className="min-w-0 flex-1">
          <span className="font-medium">Team context: </span>
          {saved ? (
            <span className="whitespace-pre-line text-muted-foreground">{saved}</span>
          ) : (
            <span className="text-muted-foreground">
              <em>none added for {shortLabel(quarterLabel)}.</em> Add what the numbers cannot show, like a paused
              campaign or a new referral partner.
            </span>
          )}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          {saved ? <Pencil data-icon="inline-start" /> : null}
          {saved ? 'Edit context' : 'Add context'}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="team-notes" className="text-sm font-medium">
        Team context for {quarterLabel}
      </label>
      <Textarea
        id="team-notes"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        rows={3}
        maxLength={1500}
        placeholder="e.g. Google Ads paused June–July. New service pages launched in August."
      />
      <p className="text-xs text-muted-foreground">
        The AI may use these as explanations, credited to the team. It won&apos;t contradict the figures.
      </p>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={handleSave} disabled={saving || busy}>
          {saving ? <Spinner data-icon="inline-start" /> : null}
          Save and update
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setDraft(saved)
            setOpen(false)
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}

// Team context, the comparison note, the qualified-lead definition and the
// AI-generated line under each glance card. Hidden for now; flip to show again.
const SHOW_CARD_FOOTER = false

// "Q3 2026" → "Q3", "September 2026" → "September".
function shortLabel(label: string): string {
  return label.split(' ')[0]
}

type GlanceItem = { key: string; title: string; text: string; change: MetricChange | null }

// Money, counts and percentages in a sentence ("$684", "1,080", "-76%",
// "+0.4 pts"), so the figures can be skimmed without reading every word.
// Thousands commas only between digits, so a sentence's own comma isn't bolded.
const FIGURE = /([−+-]?\$?\d+(?:,\d{3})*(?:\.\d+)?(?:%| pts)?)/g

// A sentence with its figures in bold.
function Figures({ text }: { text: string }) {
  return text.split(FIGURE).map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold text-foreground tabular-nums">
        {part}
      </strong>
    ) : (
      part
    ),
  )
}

// One point: an arrow for the direction (coloured by whether it's good news,
// like ChangeBadge), the metric as its title, and the AI's sentence.
function GlanceList({ items }: { items: GlanceItem[] }) {
  return (
    <ul className="flex flex-col gap-4">
      {items.map((item) => {
        const direction = item.change?.direction ?? 'flat'
        const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : ArrowRight
        return (
          <li key={item.key} className="flex gap-3">
            <Icon
              aria-hidden
              className={cn(
                'mt-0.5 size-4 shrink-0',
                item.change?.good === true && 'text-positive',
                item.change?.good === false && 'text-destructive',
                item.change?.good == null && 'text-muted-foreground',
              )}
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="font-medium">
                {item.title}
                {item.change && item.change.direction !== 'flat' ? (
                  <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">{item.change.display}</span>
                ) : null}
              </p>
              <p className="text-sm text-pretty text-muted-foreground">
                <Figures text={item.text} />
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// `empty` is shown when there's nothing in the group; without it the group is left out.
function GlanceGroup({
  label,
  className,
  items,
  empty,
}: {
  label: string
  className: string
  items: GlanceItem[]
  empty?: string
}) {
  if (items.length === 0 && !empty) return null
  return (
    <section className="flex flex-col gap-3">
      <h3 className={cn('text-xs font-semibold tracking-wider uppercase', className)}>{label}</h3>
      {items.length > 0 ? <GlanceList items={items} /> : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  )
}

// "Q3 at a glance": the AI's points sorted into biggest gains and worth
// watching by the code-computed change (good news or not), so the grouping
// can't disagree with the figures in the table below.
function AiOverviewCard({
  overview,
  regenerating = false,
  onRegenerate,
  onSaveNotes,
  aside,
}: {
  overview: AiOverview
  regenerating?: boolean
  onRegenerate?: () => void
  onSaveNotes: (quarter: string, notes: string) => Promise<void>
  /** A right-hand column beside the summary, e.g. the month's close checklist. */
  aside?: React.ReactNode
}) {
  const { facts, narrative } = overview
  const byKey = new Map(facts.metrics.map((m) => [m.key, m]))
  const items: GlanceItem[] = narrative.points
    .filter((point) => shownInOverview(point.metric))
    .map((point, i) => {
      const metric = byKey.get(point.metric)
      return { key: `${point.metric}-${i}`, title: metric?.label ?? point.metric, text: point.text, change: metric?.change ?? null }
    })
  const gains = items.filter((item) => item.change?.good === true)
  const watching = items.filter((item) => item.change?.good === false)
  const otherChanges = items.filter((item) => item.change?.good == null)
  if (narrative.watch) {
    watching.push({ key: 'watch', title: 'Also worth watching', text: narrative.watch, change: null })
  }
  const qualifiedLeads = byKey.get('qualifiedLeads')
  const period = facts.granularity === 'month' ? 'month' : 'quarter'

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {shortLabel(facts.focus.label)}
          {facts.focus.toDate ? ' So Far' : ''} at a Glance
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={onRegenerate} disabled={regenerating || !onRegenerate}>
            {regenerating ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
            Regenerate
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className={cn('flex flex-col gap-6', aside && 'lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-10')}>
        <div className="flex flex-col gap-6">
        {/* The comparison window, then the headline as an editorial sentence. */}
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {facts.focus.label}
            {facts.focus.toDate ? ' so far' : ''}, compared with {facts.focus.comparedTo}
          </p>
          <p className="font-serif text-2xl leading-snug font-medium text-balance">{narrative.headline}</p>
        </div>
        {/* Gains on the left, worth watching on the right; stacked on narrow
            screens, and when a side column takes the room. */}
        <div className={cn('grid gap-6', !aside && 'md:grid-cols-2 md:gap-10')}>
          <GlanceGroup label="Biggest gains" className="text-positive" items={gains} empty={`No clear gains this ${period}.`} />
          <GlanceGroup
            label="Worth watching"
            className="text-destructive"
            items={watching}
            empty={`Nothing worth flagging this ${period}.`}
          />
        </div>
        <GlanceGroup label="Also changed" className="text-muted-foreground" items={otherChanges} />

        {SHOW_CARD_FOOTER ? (
          <div className="flex flex-col gap-3 border-t pt-5">
            <TeamNotes
              key={`${facts.focus.key}-${overview.teamNotes ?? ''}`}
              quarterKey={facts.focus.key}
              quarterLabel={facts.focus.label}
              saved={overview.teamNotes ?? ''}
              busy={regenerating}
              onSave={onSaveNotes}
            />
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              <p>
                Changes compare {facts.focus.label}
                {facts.focus.toDate ? ' so far' : ''} with {facts.focus.comparedToDetail}.
                {facts.focus.pending
                  ? ` ${facts.focus.pending.label} comparison starts ${formatDate(facts.focus.pending.startsOn)}.`
                  : ''}
              </p>
              {qualifiedLeads?.definition ? (
                <p>
                  <span className="font-medium text-foreground">What counts as a qualified lead: </span>
                  {qualifiedLeads.definition}
                </p>
            ) : null}
            <p className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{overview.source === 'gemini' ? 'AI-generated' : 'Automated summary'}</Badge>
              {period === 'quarter' ? 'Written from the figures in the table below' : 'Written from the month’s figures'} ·{' '}
              {formatDateTime(overview.generatedAt)}
            </p>
          </div>
        </div>
        ) : null}
        </div>
        {aside ? <div className="border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">{aside}</div> : null}
      </CardContent>
    </Card>
  )
}
