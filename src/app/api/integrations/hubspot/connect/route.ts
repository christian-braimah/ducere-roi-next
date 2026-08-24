import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import * as hubspotService from '@/lib/server/hubspot/hubspot.service'

const connectHubspotSchema = z.object({
  apiKey: z.string().min(1),
})

// POST /api/integrations/hubspot/connect — validates the submitted API key
// against HubSpot itself before persisting anything, so a bad key never
// gets stored as if it were good.
export const POST = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)

  const parsed = connectHubspotSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, 'apiKey is required')
  }

  const integration = await hubspotService.connect(uid, parsed.data.apiKey)
  return NextResponse.json({ integration }, { status: 201 })
})
