import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as leadOutcomesRepo from '@/lib/server/firestore/leadOutcomes.repo'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

type Context = { params: Promise<{ projectId: string; leadId: string }> }

import { LEAD_OUTCOMES, OUTCOME_REASONS } from '@/lib/leadSources'
import { revertTimestampProblem } from '@/lib/leadOutcomeRevert'

const outcomeSchema = z
  .object({
    outcome: z.enum(LEAD_OUTCOMES),
    reason: z.string().nullable().optional(),
    // Undo: the "last updated" who/when the lead had before the change being
    // undone, put back as-is rather than stamped with now (see
    // lib/leadOutcomeRevert.ts). The time must be null or not in the future.
    revert: z
      .object({
        outcomeUpdatedAt: z
          .string()
          .max(64)
          .nullable()
          .superRefine((value, ctx) => {
            const problem = revertTimestampProblem(value)
            if (problem) ctx.addIssue({ code: 'custom', message: problem })
          }),
        outcomeUpdatedBy: z.string().max(320).nullable(),
      })
      .strict()
      .optional(),
  })
  // Not qualified and Not a lead need one of their reasons; nothing else takes one.
  .refine((body) => {
    const reasons = OUTCOME_REASONS[body.outcome]
    return reasons ? !!body.reason && reasons.includes(body.reason) : !body.reason
  }, 'Choose a reason for this status')

// PATCH /api/projects/:projectId/overview/leads/:leadId —
// sets a lead's outcome. `leadId` is the HubSpot contact id — see leadOutcomes.repo.ts for
// why this is a separate, portal-owned collection rather than a HubSpot
// write-back. With `revert`, it undoes a change instead: the previous
// status goes back with its original "last updated" time.
export const PATCH = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid, firebaseUser } = await requireAuth(request)
  const { projectId, leadId } = await params
  await requireProjectOwnership(uid, projectId)

  const parsed = outcomeSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues[0]?.message ?? `outcome must be one of: ${LEAD_OUTCOMES.join(', ')}`)
  }

  // The Warehouse Sync is the source of truth for prospects and clients.
  const synced = await hubspotService.warehouseStatusFor(leadId)
  if (synced) throw new AppError(409, `This lead's status (${synced}) comes from the Ducere Portal and can't be changed here.`)

  const caller = firebaseUser.email || uid
  const { revert } = parsed.data
  const outcome = revert
    ? await leadOutcomesRepo.revertOutcome(
        leadId,
        {
          outcome: parsed.data.outcome,
          reason: parsed.data.reason ?? null,
          outcomeUpdatedAt: revert.outcomeUpdatedAt,
          outcomeUpdatedBy: revert.outcomeUpdatedBy,
        },
        caller,
      )
    : await leadOutcomesRepo.setOutcome(leadId, parsed.data.outcome, caller, parsed.data.reason ?? null)
  return NextResponse.json({ outcome })
})
