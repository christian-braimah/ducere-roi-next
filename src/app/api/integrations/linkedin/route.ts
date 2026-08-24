import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { putSecret } from '@/lib/server/secretManager'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

function linkedinSecretName(uid: string): string {
  return `linkedin-token-${uid}`
}

// DELETE /api/integrations/linkedin
export const DELETE = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  // Best-effort invalidation of the stored token: Secret Manager has no
  // "delete a version" primitive, so we overwrite it with an empty value
  // (new version) rather than leaving the real token live.
  try {
    await putSecret(linkedinSecretName(uid), '')
  } catch {
    // If the secret was never created (user never completed the OAuth
    // flow), there's nothing to invalidate — ignore.
  }

  await integrationsRepo.removeIntegration(uid, 'linkedin')
  return new NextResponse(null, { status: 204 })
})
