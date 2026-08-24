import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

type Context = { params: Promise<{ projectId: string }> }

const ALLOWED_PROVIDERS = ['hubspot', 'linkedin', 'google-analytics']

// GET /api/projects/:projectId/metrics?provider=. Google Analytics and
// HubSpot are NOT stubs: GA4 metrics are queried live from the real Data
// API, and HubSpot's "Social" contacts are queried live via the CRM Search
// API, both on every request rather than synced/cached. LinkedIn metrics
// depend on synced data that doesn't exist yet — that branch is a stub.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const { searchParams } = new URL(request.url)
  const provider = searchParams.get('provider')

  if (!provider || !ALLOWED_PROVIDERS.includes(provider)) {
    throw new AppError(400, `provider must be one of: ${ALLOWED_PROVIDERS.join(', ')}`)
  }

  if (provider === 'google-analytics') {
    // Note: GA4 connection info is stored per-user
    // (integrations/{uid}.googleAnalytics), not per-project — one client per
    // login connects a single GA4 property, so there's no project-scoped
    // lookup needed here beyond the ownership check already done above.
    const integration = await integrationsRepo.getIntegration(uid, 'googleAnalytics')
    if (!integration || !integration.connected) {
      throw new AppError(
        400,
        'Google Analytics is not connected yet. Connect it via POST /api/integrations/google-analytics/connect first.',
      )
    }

    const metrics = await googleAnalyticsService.getWebsiteMetrics(integration.propertyId as string, {
      startDate: searchParams.get('from') ?? undefined,
      endDate: searchParams.get('to') ?? undefined,
    })
    return NextResponse.json({ provider, metrics })
  }

  if (provider === 'hubspot') {
    // Note: HubSpot connection info is stored per-user
    // (integrations/{uid}.hubspot), same as googleAnalytics above.
    const integration = await integrationsRepo.getIntegration(uid, 'hubspot')
    if (!integration || !integration.connected) {
      throw new AppError(
        400,
        'HubSpot is not connected yet. Connect it via POST /api/integrations/hubspot/connect first.',
      )
    }

    const metrics = await hubspotService.getSocialContacts({
      from: searchParams.get('from') ?? undefined,
      to: searchParams.get('to') ?? undefined,
    })
    return NextResponse.json({ provider, metrics })
  }

  // STUB: real LinkedIn metrics (impressions, clicks, spend, attributed
  // revenue) depend on synced data that doesn't exist yet.
  return NextResponse.json({ provider, metrics: [] })
})
