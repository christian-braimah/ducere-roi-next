import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { AppError } from '@/lib/server/AppError'
import { getEnv } from '@/lib/server/env'
import { bearerToken, secretMatches, syncWindow } from '@/lib/server/cron'
import * as linkedinAuth from '@/lib/server/firestore/linkedinAuth.repo'
import { syncLinkedIn } from '@/lib/server/linkedin/sync.service'

// GET /api/cron/linkedin-sync — the unattended twin of the Social page's
// "Sync from LinkedIn" button, run on a schedule (see vercel.json) so the
// LinkedIn figures are fresh without anyone pressing anything.
//
// LinkedIn has no webhook or push feed for Page analytics, and reports in
// whole days, so polling on a schedule is the only way to stay current —
// and twice a day is plenty. Recent posts keep collecting impressions for
// days after publication, which is the other reason each run re-pulls the
// whole window instead of yesterday alone.
//
// No Firebase session here: a scheduler has no signed-in user, so the
// shared CRON_SECRET is the whole of the authorisation. Without it set,
// the endpoint refuses rather than running open to the internet.

// Route handlers are static-analysed at build time; this one must always
// run per-request, and a sync is far longer than a page render.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// The full window LinkedIn serves, matching the manual button: a sync
// replaces each stored doc wholesale, so a shorter window would discard
// every day outside it rather than topping the data up.
const WINDOW_DAYS = 364

function authorize(request: NextRequest): void {
  const { cronSecret } = getEnv()
  if (!cronSecret) {
    throw new AppError(503, 'Scheduled sync is not configured: CRON_SECRET is not set')
  }
  // Vercel Cron sends CRON_SECRET as a bearer token automatically; any
  // other scheduler just has to send the same header.
  if (!secretMatches(bearerToken(request.headers.get('authorization')), cronSecret)) {
    throw new AppError(401, 'Unauthorized')
  }
}

type WorkspaceOutcome =
  | { projectId: string; ok: true; counts: { followers: number; visitors: number; content: number; posts: number }; note: string | null }
  | { projectId: string; ok: false; error: string }

async function runScheduledSync(request: NextRequest): Promise<NextResponse> {
  authorize(request)

  const today = new Date().toISOString().slice(0, 10)
  const range = syncWindow(today, WINDOW_DAYS)
  const projectIds = await linkedinAuth.listConnectedProjectIds()

  // Sequential on purpose: LinkedIn rate-limits per app, and one workspace
  // failing (an expired token, say) must not stop the rest from syncing.
  const results: WorkspaceOutcome[] = []
  for (const projectId of projectIds) {
    try {
      const sync = await syncLinkedIn(projectId, range, today)
      results.push({ projectId, ok: true, counts: sync.counts, note: sync.note })
    } catch (err) {
      const error = err instanceof AppError ? err.message : 'Sync failed'
      // Logged in full server-side: this is the only place an expired
      // LinkedIn connection surfaces, since nobody is watching a toast.
      console.error(`[cron linkedin-sync] ${projectId}`, err)
      results.push({ projectId, ok: false, error })
    }
  }

  return NextResponse.json({
    ranAt: new Date().toISOString(),
    range,
    workspaces: results.length,
    synced: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  })
}

export const GET = withApi(async (request: NextRequest) => runScheduledSync(request))
// Same handler under POST, so the schedule can be triggered by hand with a
// curl without pretending to be a browser GET.
export const POST = withApi(async (request: NextRequest) => runScheduledSync(request))
