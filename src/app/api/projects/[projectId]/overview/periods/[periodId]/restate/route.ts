import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireWorkspace } from '@/lib/server/workspace'
import { AppError } from '@/lib/server/AppError'
import * as periodsService from '@/lib/server/periods.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

const restateSchema = z.object({ reason: z.string().min(1) })

// POST /api/projects/:projectId/overview/periods/:periodId/restate —
// saves the restatement, requiring a written reason (HANDOFF.md:
// "Requires a written reason, which then displays on the page beside a
// restated badge"), and relocks the period.
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const auth = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireWorkspace(auth, projectId)

  const parsed = restateSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, 'reason is required')
  }

  const period = await periodsService.saveRestatement(
    projectId,
    periodId,
    parsed.data.reason,
    auth.firebaseUser.email || auth.uid,
  )
  return NextResponse.json({ period })
})
