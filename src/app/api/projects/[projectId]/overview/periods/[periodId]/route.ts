import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import { getRole } from '@/lib/server/roles'
import * as periodsService from '@/lib/server/periods.service'

type Context = { params: Promise<{ projectId: string; periodId: string }> }

// Each field belongs to exactly one role per HANDOFF.md's role table:
// investment/agreedFee/assumptions are CEO-only ("Total investment: enters
// and sees it" / "Assumptions: edits"), commentary/mediaSpend/reach are
// staff-only ("Commentary: writes", media spend "synced" by staff pending
// real integrations). Enforced here, not just in the UI, so a direct API
// call from the wrong role is rejected rather than silently applied.
const CEO_FIELDS = new Set(['investment', 'agreedFee', 'assumptions'])
const STAFF_FIELDS = new Set(['commentary', 'mediaSpend', 'reach'])

// PATCH /api/projects/:projectId/overview/periods/:periodId
export const PATCH = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, periodId } = await params
  await requireProjectOwnership(uid, projectId)
  const role = await getRole(uid)

  const body = (await request.json()) as Record<string, unknown>
  const allowed = role === 'ceo' ? CEO_FIELDS : STAFF_FIELDS
  const invalidKeys = Object.keys(body).filter((key) => !allowed.has(key))
  if (invalidKeys.length > 0) {
    throw new AppError(403, `The ${role} role cannot edit: ${invalidKeys.join(', ')}`)
  }

  const period = await periodsService.updatePeriod(projectId, periodId, body)
  return NextResponse.json({ period })
})
