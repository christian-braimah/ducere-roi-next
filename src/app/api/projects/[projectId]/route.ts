import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireWorkspace } from '@/lib/server/workspace'
import { AppError } from '@/lib/server/AppError'
import * as projectsRepo from '@/lib/server/firestore/projects.repo'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId — the workspace project; any other id is 404.
// No PUT or DELETE: the shared workspace isn't renamed or deleted from the
// app (Next answers 405).
export const GET = withApi<Context>(async (request, { params }) => {
  const auth = await requireAuth(request)
  const { projectId } = await params
  const workspace = await requireWorkspace(auth, projectId)
  const project = await projectsRepo.getById(workspace.id)
  if (!project) throw new AppError(404, 'Project not found')
  return NextResponse.json(project)
})
