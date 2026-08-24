import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as returnsRepo from '@/lib/server/firestore/returns.repo'
import { createMoneyRecordSchema, formatZodError, serializeMoneyRecord } from '@/lib/server/moneyRecord'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/returns
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const returns = await returnsRepo.list(project.id)
  return NextResponse.json(returns.map(serializeMoneyRecord))
})

// POST /api/projects/:projectId/returns
export const POST = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const parsed = createMoneyRecordSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const returnRecord = await returnsRepo.create(project.id, {
    amount: parsed.data.amount,
    currency: parsed.data.currency,
    occurredAt: new Date(parsed.data.occurredAt),
    source: 'manual',
  })

  return NextResponse.json(serializeMoneyRecord(returnRecord), { status: 201 })
})
