import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import { PROVIDERS, PROVIDER_FIELD, type Provider } from '@/lib/server/integrationsConstants'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

type Context = { params: Promise<{ provider: string }> }

function assertKnownProvider(provider: string): asserts provider is Provider {
  if (!PROVIDERS.includes(provider as Provider)) {
    throw new AppError(400, `Unknown provider: ${provider}`)
  }
}

// GET /api/integrations/:provider/sync-status — reports the last sync
// time/result recorded by the provider's /sync route. Defensive defaults so
// this doesn't throw if the user has never connected the provider.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { provider } = await params
  assertKnownProvider(provider)

  const integration = await integrationsRepo.getIntegration(uid, PROVIDER_FIELD[provider])
  return NextResponse.json({
    provider,
    // HubSpot isn't a per-user Firestore connection (see hubspot.service.ts)
    // — its "connected" reflects whether HUBSPOT_SERVICE_KEY is set, not
    // this doc's `connected` field.
    connected: provider === 'hubspot' ? hubspotService.isConfigured() : Boolean(integration && integration.connected),
    lastSyncedAt: integration?.lastSyncedAt || null,
    lastSyncResult: integration?.lastSyncResult || null,
  })
})
