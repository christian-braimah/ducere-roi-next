import { NextResponse, type NextRequest } from 'next/server'
import { getEnv } from '@/lib/server/env'
import { exchangeCodeForTokens } from '@/lib/server/linkedin/client'
import * as linkedinAuth from '@/lib/server/firestore/linkedinAuth.repo'

// GET /api/integrations/linkedin/callback — where LinkedIn sends the member
// back after they approve (or decline) the app.
//
// Not wrapped in withApi, and no requireAuth: this is a browser navigation
// from linkedin.com, not an API call from our own client, so it carries no
// Authorization header and must answer with a redirect rather than JSON.
// The `state` nonce is the whole authorization story here — it names the
// project and the person who started the flow, and it is single-use.
function back(outcome: string): NextResponse {
  const base = getEnv().frontendUrl.replace(/\/$/, '')
  return NextResponse.redirect(`${base}/social?linkedin=${encodeURIComponent(outcome)}`)
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = new URL(request.url).searchParams

  // LinkedIn reports a declined consent screen as ?error=user_cancelled_login
  // rather than an HTTP error, so it arrives here looking like success.
  const error = params.get('error')
  if (error) {
    console.error(`LinkedIn OAuth returned an error: ${error} — ${params.get('error_description') || 'no description'}`)
    return back(error === 'user_cancelled_login' || error === 'user_cancelled_authorize' ? 'cancelled' : 'error')
  }

  const code = params.get('code')
  const state = params.get('state')
  if (!code || !state) return back('error')

  const pending = await linkedinAuth.takeState(state)
  if (!pending) return back('expired')

  try {
    const tokens = await exchangeCodeForTokens(code, pending.uid)
    await linkedinAuth.setTokens(pending.projectId, tokens)
    return back('connected')
  } catch (err) {
    // The member is mid-redirect, so there's nowhere to show a JSON error:
    // log it and hand the page a flag it can turn into a toast.
    console.error('LinkedIn OAuth callback failed', err)
    return back('error')
  }
}
