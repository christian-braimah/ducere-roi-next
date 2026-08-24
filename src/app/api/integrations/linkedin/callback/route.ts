import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { AppError } from '@/lib/server/AppError'
import { getEnv } from '@/lib/server/env'
import { putSecret } from '@/lib/server/secretManager'
import * as linkedinOauth from '@/lib/server/linkedin/oauth'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

function linkedinSecretName(uid: string): string {
  // v1 approach: LinkedIn OAuth tokens aren't Firestore-safe (same rule as
  // the HubSpot key), so they're stored in Secret Manager too, one secret
  // per user. Caveat: putSecret() only adds a new *version* to an existing
  // secret — it does not create the secret resource. The secret
  // `linkedin-token-${uid}` is expected to already exist in Secret Manager
  // (e.g. created by an infra bootstrap step) before a user's first
  // LinkedIn connect.
  return `linkedin-token-${uid}`
}

// GET /api/integrations/linkedin/callback — the OAuth redirect target hit
// by the user's browser coming back from linkedin.com. Deliberately not
// behind requireAuth: there is no Authorization header on a browser
// redirect. Instead, `state` is verified here to recover which uid this
// callback belongs to — reject first (verifyState throws on any
// tampering/expiry) before doing anything else with the authorization
// code.
export const GET = withApi(async (request: NextRequest) => {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const state = searchParams.get('state')

  if (!code) {
    throw new AppError(400, 'Missing authorization code')
  }

  const uid = linkedinOauth.verifyState(state)
  const tokenResponse = await linkedinOauth.exchangeCodeForToken(code)

  // The access/refresh tokens are secret material just like the HubSpot key
  // — stored in Secret Manager, never in the integrations Firestore doc
  // below (which only gets connection status/scopes).
  await putSecret(linkedinSecretName(uid), JSON.stringify(tokenResponse))

  await integrationsRepo.setIntegration(uid, 'linkedin', {
    connected: true,
    connectedAt: new Date().toISOString(),
    scopes: tokenResponse.scope || null,
  })

  return NextResponse.redirect(`${getEnv().frontendUrl}/?linkedin=connected`)
})
