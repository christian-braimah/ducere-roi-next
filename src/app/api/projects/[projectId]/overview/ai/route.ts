import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as aiOverviewService from '@/lib/server/aiOverview/service'
import { todayIso } from '@/lib/server/quarters'

type Context = { params: Promise<{ projectId: string }> }

function parseYear(request: NextRequest): number {
  const raw = new URL(request.url).searchParams.get('year')
  const year = raw ? Number(raw) : new Date().getUTCFullYear()
  if (!Number.isInteger(year) || year < 2015 || year > 2100) throw new AppError(400, 'year must be a four-digit year')
  return year
}

function parseGranularity(request: NextRequest): 'quarter' | 'month' {
  return new URL(request.url).searchParams.get('granularity') === 'month' ? 'month' : 'quarter'
}

// ?focus=2026-09 (a month) or 2026-Q3 (a quarter): describe that period
// instead of the latest one.
function parseFocus(request: NextRequest, granularity: 'quarter' | 'month'): string | undefined {
  const focus = new URL(request.url).searchParams.get('focus')
  if (!focus) return undefined
  const valid = granularity === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/.test(focus) : /^\d{4}-Q[1-4]$/.test(focus)
  if (!valid) throw new AppError(400, `focus must look like ${granularity === 'month' ? '2026-09' : '2026-Q3'}`)
  const starts = granularity === 'month' ? focus : `${focus.slice(0, 4)}-${String((Number(focus.slice(-1)) - 1) * 3 + 1).padStart(2, '0')}`
  if (starts > todayIso().slice(0, 7)) throw new AppError(400, `${focus} hasn't started yet`)
  return focus
}

// GET /api/projects/:projectId/overview/ai?year=YYYY — the Overview page's
// quarter comparison plus its AI-written summary. With ?granularity=month,
// the month tab's overview instead (the year is then ignored). Served from Firestore
// unless its inputs changed or a new day's live data is due (see
// aiOverview/service.ts).
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const overview = await aiOverviewService.getAiOverview({
    uid,
    projectId,
    year: parseYear(request),
    granularity: parseGranularity(request),
    focus: parseFocus(request, parseGranularity(request)),
  })
  return NextResponse.json(overview)
})

// POST /api/projects/:projectId/overview/ai?year=YYYY — force a fresh
// overview (the card's Regenerate button). Rate-limited in the service.
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const overview = await aiOverviewService.getAiOverview({
    uid,
    projectId,
    year: parseYear(request),
    granularity: parseGranularity(request),
    focus: parseFocus(request, parseGranularity(request)),
    force: true,
  })
  return NextResponse.json(overview)
})
