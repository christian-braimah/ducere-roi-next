import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// GET /api/integrations — returns connection metadata only (connected,
// scopes, lastSyncedAt). This never includes the HubSpot key or LinkedIn
// tokens because integrationsRepo never stores them in the first place —
// those live only in Secret Manager.
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const integrations = await integrationsRepo.listIntegrations(uid)
  return NextResponse.json({ integrations })
})
