import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireWorkspace } from '@/lib/server/workspace'
import { AppError } from '@/lib/server/AppError'
import * as returnsRepo from '@/lib/server/firestore/returns.repo'
import { createMoneyRecordSchema, formatZodError, serializeMoneyRecord } from '@/lib/server/moneyRecord'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/returns
export const GET = withApi<Context>(async (request, { params }) => {
  const auth = await requireAuth(request)
  const { projectId } = await params
  const project = await requireWorkspace(auth, projectId)

  const returns = await returnsRepo.list(project.id)
  return NextResponse.json(returns.map(serializeMoneyRecord))
})

// POST /api/projects/:projectId/returns
export const POST = withApi<Context>(async (request, { params }) => {
  const auth = await requireAuth(request)
  const { projectId } = await params
  const project = await requireWorkspace(auth, projectId)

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
