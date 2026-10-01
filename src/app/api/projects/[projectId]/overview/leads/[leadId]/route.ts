import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as leadOutcomesRepo from '@/lib/server/firestore/leadOutcomes.repo'

type Context = { params: Promise<{ projectId: string; leadId: string }> }

const OUTCOMES = ['Not yet marked', 'In conversation', 'Became client', 'Not a fit', 'No response'] as const
const outcomeSchema = z.object({ outcome: z.enum(OUTCOMES) })

// PATCH /api/projects/:projectId/overview/leads/:leadId —
// sets a lead's outcome. `leadId` is the HubSpot contact id — see leadOutcomes.repo.ts for
// why this is a separate, portal-owned collection rather than a HubSpot
// write-back.
export const PATCH = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid, firebaseUser } = await requireAuth(request)
  const { projectId, leadId } = await params
  await requireProjectOwnership(uid, projectId)

  const parsed = outcomeSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, `outcome must be one of: ${OUTCOMES.join(', ')}`)
  }

  const outcome = await leadOutcomesRepo.setOutcome(leadId, parsed.data.outcome, firebaseUser.email || uid)
  return NextResponse.json({ outcome })
})
