import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { AppError } from '@/lib/server/AppError'
import { getEnv } from '@/lib/server/env'
import { putSecret } from '@/lib/server/firestore/secrets.repo'
import * as linkedinOauth from '@/lib/server/linkedin/oauth'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

function linkedinSecretName(uid: string): string {
  // LinkedIn OAuth tokens are secret material just like the HubSpot key, so
  // they're stored the same way: AES-256-GCM ciphertext in Firestore, one
  // doc per user. Unlike Secret Manager, there's no "secret resource" to
  // provision up front — putSecret() creates the doc on first write.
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
  // — stored encrypted in the serverSecrets collection, never in the
  // integrations Firestore doc below (which only gets connection
  // status/scopes in plaintext).
  await putSecret(linkedinSecretName(uid), JSON.stringify(tokenResponse))

  await integrationsRepo.setIntegration(uid, 'linkedin', {
    connected: true,
    connectedAt: new Date().toISOString(),
    scopes: tokenResponse.scope || null,
  })

  return NextResponse.redirect(`${getEnv().frontendUrl}/?linkedin=connected`)
})
