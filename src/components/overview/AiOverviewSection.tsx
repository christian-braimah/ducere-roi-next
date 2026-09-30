'use client'

import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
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

function AiOverviewSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-56" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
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

  const { facts, narrative } = overview
  const byKey = new Map(facts.metrics.map((m) => [m.key, m]))

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-muted-foreground" />
            AI overview
          </CardTitle>
          <CardDescription>
            {facts.focus.label}
            {facts.focus.toDate ? ' so far' : ''}, compared with {facts.focus.comparedTo}
          </CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" onClick={handleRegenerate} disabled={regenerating}>
              {regenerating ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              Regenerate
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-base font-medium text-balance">{narrative.headline}</p>
          <ul className="flex flex-col gap-3">
            {narrative.points.filter((point) => (point.metric as string) !== 'linkedinReach').map((point, i) => (
              <li key={`${point.metric}-${i}`} className="flex flex-col items-start gap-1.5 sm:flex-row sm:gap-3">
                <ChangeBadge change={byKey.get(point.metric)?.change ?? null} className="sm:mt-0.5 sm:w-24 sm:justify-start" />
                <span className="text-sm">{point.text}</span>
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
            Written from the figures in the quarter comparison below · {format(new Date(overview.generatedAt), 'd MMM, HH:mm')}
          </span>
        </CardFooter>
      </Card>

      <QuarterComparison facts={facts} />
    </>
  )
}
