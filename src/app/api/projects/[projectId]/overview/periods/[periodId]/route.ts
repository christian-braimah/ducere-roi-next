import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as periodsService from '@/lib/server/periods.service'
import { normalizePeriodInput, PeriodInputError } from '@/lib/server/periodInput'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// PATCH /api/projects/:projectId/overview/periods/:periodId
export const PATCH = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)

  const body = (await request.json()) as Record<string, unknown>
  let data: Record<string, unknown>
  try {
    data = normalizePeriodInput(body)
  } catch (err) {
    if (err instanceof PeriodInputError) throw new AppError(400, err.message)
    throw err
  }

  const period = await periodsService.updatePeriod(projectId, periodId, data)
  return NextResponse.json({ period })
})
