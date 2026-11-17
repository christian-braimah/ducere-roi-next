import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectAccess } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import { syncLinkedIn } from '@/lib/server/linkedin/sync.service'

type Context = { params: Promise<{ projectId: string }> }

const syncSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

// POST /api/projects/:projectId/linkedin-sync — pulls followers, visitors
// and content for a date range straight from LinkedIn and replaces the
// stored imports with them. Same destination as the .xls upload route next
// door (linkedin-import), so the Social page needs no change to show it.
export const POST = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectAccess(uid, projectId)

  const parsed = syncSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    throw new AppError(400, 'from and to are required, as YYYY-MM-DD dates')
  }

  const today = new Date().toISOString().slice(0, 10)
  const result = await syncLinkedIn(projectId, parsed.data, today)
  return NextResponse.json({ sync: result })
})
