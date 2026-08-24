import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as costsRepo from '@/lib/server/firestore/costs.repo'
import { updateMoneyRecordSchema, formatZodError, serializeMoneyRecord } from '@/lib/server/moneyRecord'

type Context = { params: Promise<{ projectId: string; costId: string }> }

// PATCH /api/projects/:projectId/costs/:costId
export const PATCH = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, costId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const parsed = updateMoneyRecordSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const data: Record<string, unknown> = { ...parsed.data }
  if (data.occurredAt) {
    data.occurredAt = new Date(data.occurredAt as string)
  }

  const cost = await costsRepo.update(project.id, costId, data)
  if (!cost) {
    throw new AppError(404, 'Cost not found')
  }

  return NextResponse.json(serializeMoneyRecord(cost))
})

// DELETE /api/projects/:projectId/costs/:costId
export const DELETE = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, costId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const removed = await costsRepo.remove(project.id, costId)
  if (!removed) {
    throw new AppError(404, 'Cost not found')
  }

  return new NextResponse(null, { status: 204 })
})
