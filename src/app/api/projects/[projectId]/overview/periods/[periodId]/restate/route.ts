import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { requireRole } from '@/lib/server/roles'
import { AppError } from '@/lib/server/AppError'
import * as periodsService from '@/lib/server/periods.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

const restateSchema = z.object({ reason: z.string().min(1) })

// POST /api/projects/:projectId/overview/periods/:periodId/restate — CEO
// only. Saves the restatement, requiring a written reason (HANDOFF.md:
// "Requires a written reason, which then displays on the page beside a
// restated badge"), and relocks the period.
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid, firebaseUser } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)
  await requireRole(uid, 'ceo')

  const parsed = restateSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, 'reason is required')
  }

  const period = await periodsService.saveRestatement(
    projectId,
    periodId,
    parsed.data.reason,
    firebaseUser.email || uid,
  )
  return NextResponse.json({ period })
})
