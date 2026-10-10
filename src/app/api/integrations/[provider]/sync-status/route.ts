import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import { PROVIDERS, PROVIDER_FIELD, type Provider } from '@/lib/server/integrationsConstants'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'

type Context = { params: Promise<{ provider: string }> }

function assertKnownProvider(provider: string): asserts provider is Provider {
  if (!PROVIDERS.includes(provider as Provider)) {
    throw new AppError(400, `Unknown provider: ${provider}`)
  }
}

// GET /api/integrations/:provider/sync-status — reports the last sync
// time/result recorded by the provider's /sync route (on the workspace's
// integrations doc). Defensive defaults so this doesn't throw if a provider
// has never been synced.
export const GET = withApi<Context>(async (request, { params }) => {
  await requireAuth(request)
  const { provider } = await params
  assertKnownProvider(provider)

  const integration = await integrationsRepo.getIntegration(PROVIDER_FIELD[provider])

  // Every provider is one account-wide connection set by a server env var
  // (see hubspot.service.ts / googleAds.service.ts / gaPropertyId()), so
  // "connected" reflects that, not anything stored on the doc.
  const connected =
    provider === 'hubspot'
      ? hubspotService.isConfigured()
      : provider === 'google-ads'
        ? googleAdsService.isConfigured()
        : googleAnalyticsService.gaPropertyId() !== null

  return NextResponse.json({
    provider,
    connected,
    lastSyncedAt: integration?.lastSyncedAt || null,
    lastSyncResult: integration?.lastSyncResult || null,
  })
})
