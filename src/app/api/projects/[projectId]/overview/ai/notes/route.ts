import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as overviewNotesRepo from '@/lib/server/firestore/overviewNotes.repo'

type Context = { params: Promise<{ projectId: string }> }

const MAX_NOTES_LENGTH = 1500

const putSchema = z.object({
  // A quarter, or a month for the month tab's overview.
  quarter: z.string().regex(/^\d{4}-(Q[1-4]|(0[1-9]|1[0-2]))$/, 'quarter must look like 2026-Q3 (or a month, 2026-09)'),
  notes: z.string().max(MAX_NOTES_LENGTH, `Notes can be up to ${MAX_NOTES_LENGTH} characters`),
})

// PUT /api/projects/:projectId/overview/ai/notes — saves the team's context
// notes for one quarter (or month). The next GET of the overview regenerates its
// narrative with them (notes are part of its inputs key).
export const PUT = withApi<Context>(async (request: NextRequest, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const parsed = putSchema.safeParse(await request.json())
  if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? 'Invalid notes')
  const { quarter, notes } = parsed.data
  await overviewNotesRepo.setQuarter(projectId, Number(quarter.slice(0, 4)), quarter, notes.trim())
  return NextResponse.json({ quarter, notes: notes.trim() })
})
