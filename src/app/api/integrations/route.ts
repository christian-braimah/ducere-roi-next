import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'

// GET /api/integrations — returns the caller's integrations/{uid} doc as-is:
// connection metadata only (e.g. connected, connectedAt, propertyId,
// lastSyncedAt, lastSyncResult). No credentials are stored there, so none
// can be returned: HubSpot, Zoom and Webflow use account-wide keys from
// server env vars (see lib/server/env.ts), and GA4/BigQuery use the shared
// service account.
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const integrations = await integrationsRepo.listIntegrations(uid)
  return NextResponse.json({ integrations })
})
