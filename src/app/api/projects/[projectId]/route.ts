import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as projectsRepo from '@/lib/server/firestore/projects.repo'

type Context = { params: Promise<{ projectId: string }> }

const updateSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'No fields to update' })

function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(', ')
}

// GET /api/projects/:projectId — requireProjectOwnership already fetched and
// ownership-checked the project, so this just echoes it back.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)
  return NextResponse.json(project)
})

// PUT /api/projects/:projectId — partial-looking but actually full-replace
// semantics per the route's HTTP verb; ownerId is not part of updateSchema
// at all, so there's no way for this call to reassign a project's owner.
export const PUT = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const parsed = updateSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const updated = await projectsRepo.update(project.id, parsed.data)
  return NextResponse.json(updated)
})

export const DELETE = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  await projectsRepo.remove(project.id)
  return new NextResponse(null, { status: 204 })
})
