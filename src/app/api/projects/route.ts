import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import { workspaceProjectId } from '@/lib/server/workspace'
import * as projectsRepo from '@/lib/server/firestore/projects.repo'

// GET /api/projects — the one shared workspace (DEFAULT_PROJECT_ID), as a
// one-item list so the client's project handling stays the same. Every
// signed-in user gets the same workspace; there is nothing to create. 503
// when DEFAULT_PROJECT_ID isn't set, or names a project that doesn't exist
// (a server setting, not something the caller can fix).
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)
  const id = workspaceProjectId()
  const project = await projectsRepo.getById(id)
  if (!project) {
    throw new AppError(503, 'The workspace in DEFAULT_PROJECT_ID wasn’t found. Check the project id and redeploy.')
  }
  return NextResponse.json([project])
})

// No POST: projects are no longer created from the app (Next answers 405).
