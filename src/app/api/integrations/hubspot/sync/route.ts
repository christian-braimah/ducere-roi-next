import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// POST /api/integrations/hubspot/sync — synchronous manual sync (the
// request blocks until it finishes). hubspotService.sync() is currently a
// STUB returning `{ synced: 0, source: 'hubspot' }`; real campaign/deal/
// ad-spend syncing into costs/returns is a follow-up task. Records the
// result + timestamp on the integration doc regardless, so
// GET /:provider/sync-status has something to report even against the
// stub.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const result = await hubspotService.sync()
  await integrationsRepo.setIntegration(uid, 'hubspot', {
    ...(await integrationsRepo.getIntegration(uid, 'hubspot')),
    lastSyncedAt: new Date().toISOString(),
    lastSyncResult: result,
  })

  return NextResponse.json(result)
})
