import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as integrationsRepo from '@/lib/server/firestore/integrations.repo'
import * as googleAnalyticsService from '@/lib/server/google-analytics/googleAnalytics.service'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'
import { upstreamReason } from '@/lib/server/upstreamReason'
import { resolveReportRange } from '@/lib/server/google-analytics/reportRange'
import { bucketKey, bucketKeys, granularityFor, reportingToday } from '@/lib/monthRange'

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
          .catch((error: unknown) => {
            console.error('Website metrics: HubSpot form submissions failed', error)
            return {
              range: {
                from: requestedRange.from ?? '',
                to: requestedRange.to ?? '',
              },
              form: null,
              totalSubmissions: 0,
              uniqueContacts: 0,
              byMonth: [],
              byDay: [],
              recentSubmissions: [],
              unavailableReason: `HubSpot form submissions unavailable: ${upstreamReason(error)}.`,
            }
          })
      : Promise.resolve({
          range: {
            from: requestedRange.from ?? '',
            to: requestedRange.to ?? '',
          },
          form: null,
          totalSubmissions: 0,
          uniqueContacts: 0,
          byMonth: [],
          byDay: [],
          recentSubmissions: [],
          unavailableReason: 'HubSpot is not connected yet. Set HUBSPOT_SERVICE_KEY and redeploy.',
        })

    const propertyId = integration.propertyId as string
    // The range every report covers, worked out up front (the summary would
    // resolve the same one) so all the GA4 reports run at once rather than
    // the city, chart and blog reports waiting for the summary first.
    const range = resolveReportRange({ startDate: requestedRange.from, endDate: requestedRange.to })
    const gaRange = { startDate: range.from, endDate: range.to }
    const metricsPromise = googleAnalyticsService.getWebsiteMetrics(propertyId, gaRange)
    // A failure here only hides the city card rather than failing the whole page.
    // 100 cities, so the page's filters still have a full list to show.
    const citiesPromise = googleAnalyticsService.getUsersByCity(propertyId, gaRange, 100).catch((err: unknown) => {
      console.error('Website metrics: users by city failed', err instanceof Error ? err.message : err)
      return null
    })
    // The charts cover the same range as the summary, one point per day,
    // week or month depending on its length.
    const growthPromise = googleAnalyticsService.getWebsiteGrowth(propertyId, range)
    const channelPromise = googleAnalyticsService.getTrafficByChannel(propertyId, range)
    // Blog posts for the same range. Like the city card, a failure only
    // hides the blog section.
    const blogsPromise = googleAnalyticsService.getBlogPerformance(propertyId, gaRange).catch((err: unknown) => {
      console.error('Website metrics: blog performance failed', err instanceof Error ? err.message : err)
      return null
    })
    const [metrics, usersByCity, growth, channelGrowth, contactFormResult, blogs] = await Promise.all([
      metricsPromise,
      citiesPromise,
      growthPromise,
      channelPromise,
      contactFormPromise,
      blogsPromise,
    ])

    // Submissions bucketed to match the other charts (up to today).
    const today = reportingToday()
    const chartTo = metrics.range.to < today ? metrics.range.to : today
    const granularity = granularityFor(metrics.range.from, metrics.range.to)
    const submissionsByPeriod = new Map(
      metrics.range.from <= chartTo ? bucketKeys(metrics.range.from, chartTo, granularity).map((key) => [key, 0]) : [],
    )
    for (const day of contactFormResult.byDay) {
      const key = bucketKey(day.date, granularity, metrics.range.from)
      if (submissionsByPeriod.has(key)) submissionsByPeriod.set(key, (submissionsByPeriod.get(key) ?? 0) + day.submissions)
    }
    const contactForm = {
      ...contactFormResult,
      granularity,
      byPeriod: [...submissionsByPeriod.entries()].map(([period, submissions]) => ({ period, submissions })),
    }

    return NextResponse.json({
      provider,
      metrics: { ...metrics, usersByCity, blogs, growth, channelGrowth, contactForm },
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
