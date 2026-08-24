import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as returnsRepo from '@/lib/server/firestore/returns.repo'
import { updateMoneyRecordSchema, formatZodError, serializeMoneyRecord } from '@/lib/server/moneyRecord'

type Context = { params: Promise<{ projectId: string; returnId: string }> }

// PATCH /api/projects/:projectId/returns/:returnId
export const PATCH = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, returnId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const parsed = updateMoneyRecordSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const data: Record<string, unknown> = { ...parsed.data }
  if (data.occurredAt) {
    data.occurredAt = new Date(data.occurredAt as string)
  }

  const returnRecord = await returnsRepo.update(project.id, returnId, data)
  if (!returnRecord) {
    throw new AppError(404, 'Return not found')
  }

  return NextResponse.json(serializeMoneyRecord(returnRecord))
})

// DELETE /api/projects/:projectId/returns/:returnId
export const DELETE = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, returnId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const removed = await returnsRepo.remove(project.id, returnId)
  if (!removed) {
    throw new AppError(404, 'Return not found')
  }

  return new NextResponse(null, { status: 204 })
})
