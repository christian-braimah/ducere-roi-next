import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectAccess } from '@/lib/server/projectOwnership'
import { getEnv } from '@/lib/server/env'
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

// GET /api/projects/:projectId — requireProjectAccess already fetched and
// ownership-checked the project, so this just echoes it back.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectAccess(uid, projectId)
  return NextResponse.json(project)
})

// PUT /api/projects/:projectId — partial-looking but actually full-replace
// semantics per the route's HTTP verb; ownerId is not part of updateSchema
// at all, so there's no way for this call to reassign a project's owner.
export const PUT = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectAccess(uid, projectId)
  // Everyone may use the shared workspace, but only its owner renames it.
  if (project.ownerId !== uid) throw new AppError(403, 'Only the workspace’s owner can change its details.')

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
  const project = await requireProjectAccess(uid, projectId)
  // The shared workspace holds everyone's data: it's never deleted from the app.
  if (project.id === getEnv().workspaceProjectId) throw new AppError(409, 'The shared Ducere workspace can’t be deleted.')
  if (project.ownerId !== uid) throw new AppError(403, 'Forbidden')

  await projectsRepo.remove(project.id)
  return new NextResponse(null, { status: 204 })
})
