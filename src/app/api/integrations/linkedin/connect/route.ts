import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectAccess } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import { getAuthorizeUrl } from '@/lib/server/linkedin/client'
import * as linkedinAuth from '@/lib/server/firestore/linkedinAuth.repo'

// GET /api/integrations/linkedin/connect?projectId=... — starts the OAuth
// handshake. Returns the URL rather than redirecting: the caller is a fetch
// from the Social page, not a navigation, so the page opens the URL itself
// after showing the "you'll be sent to LinkedIn" state.
//
// The member who follows it must be an ADMINISTRATOR of the Page in
// LINKEDIN_ORGANIZATION_ID — LinkedIn issues the analytics scopes against
// their Page roles, so a non-admin completes the flow and then gets 403s.
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const projectId = new URL(request.url).searchParams.get('projectId')
  if (!projectId) throw new AppError(400, 'projectId is required')
  await requireProjectAccess(uid, projectId)

  // Single-use nonce, stored server-side: the callback arrives as a bare
  // browser redirect with no ID token, so this is what proves the callback
  // belongs to a flow this person actually started.
  const state = crypto.randomUUID()
  await linkedinAuth.putState(state, { projectId, uid, createdAt: Date.now() })

  return NextResponse.json({ authorizeUrl: getAuthorizeUrl(state) })
})
