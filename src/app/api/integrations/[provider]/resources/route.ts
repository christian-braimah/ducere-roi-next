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

  // GA4 is the one provider with no sub-resource to list: a HubSpot
  // connection is an account you then map individual campaigns/deals out
  // of, but a GA4 connection *is* a single property — there's nothing
  // further underneath it to choose from.
  if (provider === 'google-analytics') {
    throw new AppError(
      400,
      'google-analytics has no mappable sub-resources — a GA4 property is connected directly via its propertyId, not mapped to a project',
    )
  }

  const result = await hubspotService.listResources()
  return NextResponse.json(result)
})
