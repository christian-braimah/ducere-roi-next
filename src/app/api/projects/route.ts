import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as projectsRepo from '@/lib/server/firestore/projects.repo'
import { getEnv } from '@/lib/server/env'

// Unknown keys (e.g. a client-supplied `ownerId`) are stripped by zod's
// default object parsing, so ownerId can never be set/changed via the body.
const createSchema = z.object({
  name: z.string().min(1, 'name is required'),
  description: z.string().optional(),
})

function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(', ')
}

// GET /api/projects — the shared Ducere workspace, for everyone, when
// DEFAULT_PROJECT_ID is set (see projectOwnership.ts); otherwise only the
// caller's own projects (listByOwner filters by uid).
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const workspaceId = getEnv().workspaceProjectId
  if (workspaceId) {
    const workspace = await projectsRepo.get(workspaceId)
    return NextResponse.json(workspace ? [workspace] : [])
  }
  const projects = await projectsRepo.listByOwner(uid)
  return NextResponse.json(projects)
})

// POST /api/projects — ownerId is set explicitly to the verified uid, AFTER
// zod parsing, rather than trusting any ownerId the client might have
// included in the body.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  // Everyone works in the shared workspace, so nobody starts a project of their own.
  if (getEnv().workspaceProjectId) {
    throw new AppError(409, 'Everyone works in the shared Ducere workspace, so new projects can’t be created.')
  }

  const parsed = createSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const project = await projectsRepo.create({ ...parsed.data, ownerId: uid })
  return NextResponse.json(project, { status: 201 })
})
