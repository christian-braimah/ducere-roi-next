import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireWorkspace } from '@/lib/server/workspace'
import { getAlerts } from '@/lib/server/alerts.service'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/alerts — the Alerts page and the sidebar's
// count: what needs attention, worked out now (see alerts.service.ts).
export const GET = withApi<Context>(async (request: NextRequest, { params }) => {
  const auth = await requireAuth(request)
  const { projectId } = await params
  await requireWorkspace(auth, projectId)
  return NextResponse.json(await getAlerts(projectId))
})
