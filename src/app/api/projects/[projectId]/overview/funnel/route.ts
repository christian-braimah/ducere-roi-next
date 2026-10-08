import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import { getPeriodFunnel } from '@/lib/server/leadFunnel.service'
import { todayIso } from '@/lib/server/quarters'
import { defaultPeriod, isValidPeriod, type OverviewPeriod, type PeriodKind } from '@/lib/overviewPeriods'

type Context = { params: Promise<{ projectId: string }> }

const KINDS: PeriodKind[] = ['month', 'quarter', 'year', 'all']

// GET /api/projects/:projectId/overview/funnel?kind=month&key=2026-09 — the
// Overview's "From lead to client" and "What it cost" for a period (see
// leadFunnel.service.ts). Without a key, the kind's default period.
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)
  if (!hubspotService.isConfigured()) throw new AppError(503, 'HubSpot is not connected')

  const searchParams = new URL(request.url).searchParams
  const kind = (searchParams.get('kind') ?? 'month') as PeriodKind
  if (!KINDS.includes(kind)) throw new AppError(400, `kind must be one of: ${KINDS.join(', ')}`)
  const today = todayIso()
  const key = searchParams.get('key')
  const period: OverviewPeriod = key ? { kind, key } : defaultPeriod(kind, today)
  if (!isValidPeriod(period, today)) throw new AppError(400, `No ${kind} ${key} to show`)
  return NextResponse.json(await getPeriodFunnel(projectId, period, today))
})
