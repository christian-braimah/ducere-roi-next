import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import { PROVIDERS, type Provider } from '@/lib/server/integrationsConstants'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

type Context = { params: Promise<{ provider: string }> }

function assertKnownProvider(provider: string): asserts provider is Provider {
  if (!PROVIDERS.includes(provider as Provider)) {
    throw new AppError(400, `Unknown provider: ${provider}`)
  }
}

// GET /api/integrations/:provider/resources — lists the provider's raw
// resources (HubSpot campaigns/deals) available to map to a project via
// source-mappings. hubspotService.listResources() is currently a STUB that
// returns a placeholder `{ todo: true, note }` shape rather than real data —
// this keeps the route contract stable so the frontend can build the
// mapping UI against it before the real HubSpot API call is implemented.
export const GET = withApi<Context>(async (request, { params }) => {
  await requireAuth(request)
  const { provider } = await params
  assertKnownProvider(provider)

  // GA4 and Google Ads are both providers with no sub-resource to list: a
  // HubSpot connection is an account you then map individual campaigns/
  // deals out of, but a GA4 connection *is* a single property and a Google
  // Ads connection *is* a single BigQuery dataset — there's nothing further
  // underneath either to choose from.
  if (provider === 'google-analytics' || provider === 'google-ads') {
    throw new AppError(
      400,
      `${provider} has no mappable sub-resources — it's set up directly via ${provider === 'google-analytics' ? 'GA4_PROPERTY_ID' : 'GOOGLE_ADS_BIGQUERY_DATASET_ID'}, not mapped to a project`,
    )
  }

  const result = await hubspotService.listResources()
  return NextResponse.json(result)
})
