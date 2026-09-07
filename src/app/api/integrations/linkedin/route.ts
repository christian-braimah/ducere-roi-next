import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { putSecret } from '@/lib/server/firestore/secrets.repo'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

function linkedinSecretName(uid: string): string {
  return `linkedin-token-${uid}`
}

// DELETE /api/integrations/linkedin
export const DELETE = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  // Best-effort invalidation of the stored token: overwrite it with an
  // empty value rather than leaving the real token live. (If the doc was
  // never created — user never completed the OAuth flow — this just
  // writes an empty doc, which is harmless.)
  try {
    await putSecret(linkedinSecretName(uid), '')
  } catch {
    // Ignore — nothing to invalidate.
  }

  await integrationsRepo.removeIntegration(uid, 'linkedin')
  return new NextResponse(null, { status: 204 })
})
