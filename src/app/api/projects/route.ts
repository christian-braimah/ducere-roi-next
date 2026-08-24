import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as projectsRepo from '@/lib/server/firestore/projects.repo'

// Unknown keys (e.g. a client-supplied `ownerId`) are stripped by zod's
// default object parsing, so ownerId can never be set/changed via the body.
const createSchema = z.object({
  name: z.string().min(1, 'name is required'),
  description: z.string().optional(),
})

function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(', ')
}

// GET /api/projects — only ever returns projects owned by the caller;
// listByOwner does the filtering by uid, so there's no separate
// authorization check needed here.
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const projects = await projectsRepo.listByOwner(uid)
  return NextResponse.json(projects)
})

// POST /api/projects — ownerId is set explicitly to the verified uid, AFTER
// zod parsing, rather than trusting any ownerId the client might have
// included in the body.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const parsed = createSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const project = await projectsRepo.create({ ...parsed.data, ownerId: uid })
  return NextResponse.json(project, { status: 201 })
})
