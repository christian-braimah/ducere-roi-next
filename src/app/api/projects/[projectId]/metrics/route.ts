import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

type Context = { params: Promise<{ projectId: string }> }

const ALLOWED_PROVIDERS = ['hubspot', 'google-analytics']

// GET /api/projects/:projectId/metrics?provider=. GA4 metrics are queried
// live from the real Data API, and HubSpot's "Social" contacts are queried
// live via the CRM Search API, both on every request rather than
// synced/cached.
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

    const requestedRange = {
      from: searchParams.get('from') ?? undefined,
      to: searchParams.get('to') ?? undefined,
    }

    const contactFormPromise = hubspotService.isConfigured()
      ? hubspotService
          .getContactFormSubmissions(requestedRange)
          .catch((error: unknown) => ({
            range: {
              from: requestedRange.from ?? '',
              to: requestedRange.to ?? '',
            },
            form: null,
            totalSubmissions: 0,
            uniqueContacts: 0,
            byMonth: [],
            recentSubmissions: [],
            unavailableReason: error instanceof Error ? error.message : 'HubSpot form submissions unavailable.',
          }))
      : Promise.resolve({
          range: {
            from: requestedRange.from ?? '',
            to: requestedRange.to ?? '',
          },
          form: null,
          totalSubmissions: 0,
          uniqueContacts: 0,
          byMonth: [],
          recentSubmissions: [],
          unavailableReason: 'HubSpot is not connected yet. Set HUBSPOT_SERVICE_KEY and redeploy.',
        })

    const propertyId = integration.propertyId as string
    const metricsPromise = googleAnalyticsService.getWebsiteMetrics(propertyId, {
      startDate: requestedRange.from,
      endDate: requestedRange.to,
    })
    // Same range the summary resolved to. A failure here only hides the
    // city card rather than failing the whole page.
    const citiesPromise = metricsPromise.then(({ range }) =>
      // 100 cities, so the page's filters still have a full list to show.
      googleAnalyticsService.getUsersByCity(propertyId, { startDate: range.from, endDate: range.to }, 100).catch((err: unknown) => {
        console.error('Website metrics: users by city failed', err instanceof Error ? err.message : err)
        return null
      }),
    )
    const [metrics, usersByCity, growth, channelGrowth, contactFormResult] = await Promise.all([
      metricsPromise,
      citiesPromise,
      // Month-over-month growth trend for the chart — independent of the
      // from/to range above (always a fixed trailing window), same
      // reasoning as WebsitePage's separate "at a glance" vs. "over time"
      // sections.
      googleAnalyticsService.getWebsiteGrowth(propertyId),
      googleAnalyticsService.getTrafficByChannel(propertyId),
      contactFormPromise,
    ])
    return NextResponse.json({
      provider,
      metrics: { ...metrics, usersByCity, growth, channelGrowth, contactForm: contactFormResult },
    })
  }

  if (provider === 'hubspot') {
    // Unlike googleAnalytics above, HubSpot isn't a per-user connection —
    // it's one account-wide Service Key set via HUBSPOT_SERVICE_KEY (see
    // hubspot/client.ts), so there's no per-user Firestore flag to check.
    if (!hubspotService.isConfigured()) {
      throw new AppError(400, 'HubSpot is not connected yet. Set HUBSPOT_SERVICE_KEY and redeploy.')
    }

    const metrics = await hubspotService.getSocialContacts({
      from: searchParams.get('from') ?? undefined,
      to: searchParams.get('to') ?? undefined,
    })
    return NextResponse.json({ provider, metrics })
  }

  throw new AppError(400, `Unhandled provider: ${provider}`)
})
