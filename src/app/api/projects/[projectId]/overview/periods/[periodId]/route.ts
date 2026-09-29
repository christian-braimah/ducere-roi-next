import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as periodsService from '@/lib/server/periods.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// The only fields a period edit may touch. There is one shared view (no
// CEO/staff split), so anyone with access to the project can edit any of
// them; the period's own lock (periodsService.updatePeriod) still applies.
const EDITABLE_FIELDS = new Set(['investment', 'agreedFee', 'assumptions', 'commentary', 'mediaSpend', 'reach'])

// PATCH /api/projects/:projectId/overview/periods/:periodId
export const PATCH = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)

  const body = (await request.json()) as Record<string, unknown>
  const invalidKeys = Object.keys(body).filter((key) => !EDITABLE_FIELDS.has(key))
  if (invalidKeys.length > 0) {
    throw new AppError(400, `These fields can't be edited: ${invalidKeys.join(', ')}`)
  }

  const period = await periodsService.updatePeriod(projectId, periodId, body)
  return NextResponse.json({ period })
})
