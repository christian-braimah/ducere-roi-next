import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireWorkspace } from '@/lib/server/workspace'
import * as periodsService from '@/lib/server/periods.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// POST /api/projects/:projectId/overview/periods/:periodId/unlock —
// temporarily reopens a closed period for editing; a reason isn't
// required until POST .../restate actually saves the change.
export const POST = withApi<Context>(async (request: NextRequest, { params }) => {
  const auth = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireWorkspace(auth, projectId)

  const period = await periodsService.unlockForRestate(projectId, periodId)
  return NextResponse.json({ period })
})
