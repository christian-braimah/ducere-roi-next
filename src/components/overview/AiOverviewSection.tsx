'use client'

import { formatDate, formatDateTime } from '@/lib/formatDate'
import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { getAiOverview, regenerateAiOverview, type AiOverview } from '@/services/aiOverviewService'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { ChangeBadge } from './ChangeBadge'
import { QuarterComparison } from './QuarterComparison'
import { shownInOverview } from '@/lib/aiOverview/groups'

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

// Top of the Overview page: an AI-written summary of the year's quarters,
// with the code-computed comparison table right below it so every sentence
// can be checked against the figures it came from. Loaded once per
// project/year rather than after every field save on the page — the server
// regenerates when inputs change, so edits show up on the next visit or via
// Regenerate, without calling the model on every blur.
export function AiOverviewSection({ idToken, projectId, year }: { idToken: string; projectId: string; year: number }) {
  const [overview, setOverview] = useState<AiOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [regenerating, setRegenerating] = useState(false)

  useEffect(() => {
    let cancelled = false
    setOverview(null)
    setError(null)
    getAiOverview(idToken, projectId, year)
      .then((data) => !cancelled && setOverview(data))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : 'Unable to load the AI overview'))
    return () => {
      cancelled = true
    }
  }, [idToken, projectId, year])

  const handleRegenerate = useCallback(async () => {
    setRegenerating(true)
    try {
      setOverview(await regenerateAiOverview(idToken, projectId, year))
      toast.success('AI overview regenerated')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to regenerate the AI overview')
    } finally {
      setRegenerating(false)
    }
  }, [idToken, projectId, year])

  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>Unable to load the AI overview</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  }

  if (!overview) return <AiOverviewSkeleton />

  return (
    <>
      <AiOverviewCard overview={overview} regenerating={regenerating} onRegenerate={handleRegenerate} />
      <QuarterComparison facts={overview.facts} />
    </>
  )
}

function AiOverviewCard({
  overview,
  regenerating = false,
  onRegenerate,
}: {
  overview: AiOverview
  regenerating?: boolean
  onRegenerate?: () => void
}) {
  const { facts, narrative } = overview
  const byKey = new Map(facts.metrics.map((m) => [m.key, m]))
  const points = narrative.points.filter((point) => shownInOverview(point.metric))

  return (
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </div>
          <div className="min-w-0">
            <CardTitle>AI Overview</CardTitle>
            <CardDescription>
              {facts.focus.label}
              {facts.focus.toDate ? ' so far' : ''}, compared with {facts.focus.comparedTo}
              {facts.focus.pending
                ? ` · ${facts.focus.pending.label} comparison starts ${formatDate(facts.focus.pending.startsOn)}`
                : ''}
            </CardDescription>
          </div>
        </div>
        <CardAction className="self-center">
          <Button variant="ghost" size="sm" onClick={onRegenerate} disabled={regenerating || !onRegenerate}>
            {regenerating ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
            Regenerate
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-base font-medium text-balance">{narrative.headline}</p>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {points.map((point, i) => (
            <li key={`${point.metric}-${i}`} className="flex flex-col items-start gap-3 rounded-xl bg-muted/50 p-4">
              <ChangeBadge change={byKey.get(point.metric)?.change ?? null} />
              <p className="text-sm text-pretty">{point.text}</p>
            </li>
          ))}
        </ul>
        {narrative.watch ? (
          <Alert>
            <TriangleAlert />
            <AlertTitle>Worth watching</AlertTitle>
            <AlertDescription>{narrative.watch}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="flex-wrap gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary">{overview.source === 'gemini' ? 'AI-generated' : 'Automated summary'}</Badge>
        <span>
          Written from the figures in the quarter comparison below · {formatDateTime(overview.generatedAt)}
        </span>
      </CardFooter>
    </Card>
  )
}
