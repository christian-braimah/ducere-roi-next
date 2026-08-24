import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as linkedinService from '@/lib/server/linkedin/linkedin.service'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// POST /api/integrations/linkedin/sync — same shape/caveats as the HubSpot
// sync route; linkedinService.sync() is also a STUB for now.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const result = await linkedinService.sync()
  await integrationsRepo.setIntegration(uid, 'linkedin', {
    ...(await integrationsRepo.getIntegration(uid, 'linkedin')),
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
