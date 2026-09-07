import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as googleAdsService from '@/lib/server/google-ads/googleAds.service'

// Google Ads has no OAuth/API-key to validate a shape for — just the
// BigQuery dataset ID the user copies out of the BigQuery console after
// setting up BigQuery Data Transfer Service for Google Ads on it.
const connectGoogleAdsSchema = z.object({
  datasetId: z.string().min(1),
})

// POST /api/integrations/google-ads/connect
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const parsed = connectGoogleAdsSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, 'datasetId is required')
  }

  const integration = await googleAdsService.connect(uid, parsed.data.datasetId)
  return NextResponse.json({ integration }, { status: 201 })
})
