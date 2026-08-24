import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as costsRepo from '@/lib/server/firestore/costs.repo'
import { createMoneyRecordSchema, formatZodError, serializeMoneyRecord } from '@/lib/server/moneyRecord'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/costs
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const costs = await costsRepo.list(project.id)
  return NextResponse.json(costs.map(serializeMoneyRecord))
})

// POST /api/projects/:projectId/costs
export const POST = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const parsed = createMoneyRecordSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, formatZodError(parsed.error))
  }

  const cost = await costsRepo.create(project.id, {
    amount: parsed.data.amount,
    currency: parsed.data.currency,
    occurredAt: new Date(parsed.data.occurredAt),
    source: 'manual',
  })

  return NextResponse.json(serializeMoneyRecord(cost), { status: 201 })
})
