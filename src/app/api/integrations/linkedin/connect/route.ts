import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as linkedinOauth from '@/lib/server/linkedin/oauth'

// POST /api/integrations/linkedin/connect — first leg of the OAuth flow.
// Doesn't redirect itself; hands the frontend a URL (with the signed
// `state` param embedding uid) to send the browser to.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const authorizeUrl = linkedinOauth.buildAuthorizeUrl(uid)
  return NextResponse.json({ authorizeUrl })
})
