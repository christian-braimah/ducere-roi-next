import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// GET /api/integrations — returns the workspace's integrations doc as-is:
// sync metadata only (lastSyncedAt, lastSyncResult per provider). No credentials are stored there, so none
// can be returned: HubSpot, Zoom and Webflow use account-wide keys from
// server env vars (see lib/server/env.ts), and GA4/BigQuery use the shared
// service account, with the property set in GA4_PROPERTY_ID.
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)
  const integrations = await integrationsRepo.listIntegrations()
  return NextResponse.json({ integrations })
})
