import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as periodsService from '@/lib/server/periods.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// POST /api/projects/:projectId/overview/periods/:periodId/unlock —
// temporarily reopens a closed period for editing; a reason isn't
// required until POST .../restate actually saves the change.
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)

  const period = await periodsService.unlockForRestate(projectId, periodId)
  return NextResponse.json({ period })
})
