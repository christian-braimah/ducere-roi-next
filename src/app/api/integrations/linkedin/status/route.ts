import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectAccess } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import { getEnv } from '@/lib/server/env'
import * as linkedinAuth from '@/lib/server/firestore/linkedinAuth.repo'

// GET /api/integrations/linkedin/status?projectId=... — whether the
// workspace's LinkedIn Page is connected, for the Social page's Connect /
// Sync button. Returns metadata only: no token material is ever included in
// a response (see firestore/linkedinAuth.repo.ts).
export const GET = withApi(async (request: NextRequest) => {
  const { uid } = await requireAuth(request)
  const projectId = new URL(request.url).searchParams.get('projectId')
  if (!projectId) throw new AppError(400, 'projectId is required')
  await requireProjectAccess(uid, projectId)

  const { linkedinClientId, linkedinOrganizationId } = getEnv()
  const configured = Boolean(linkedinClientId && linkedinOrganizationId)
  const tokens = configured ? await linkedinAuth.getTokens(projectId) : null

  return NextResponse.json({
    // Distinguishes "nobody has connected it yet" from "this deployment has
    // no LinkedIn app configured at all", which need different UI.
    configured,
    connected: Boolean(tokens),
    connectedAt: tokens?.connectedAt ?? null,
    expiresAt: tokens ? new Date(tokens.expiresAt).toISOString() : null,
    // A connection with no refresh token has to be renewed by hand every
    // 60 days; worth surfacing rather than discovering on expiry.
    renewable: Boolean(tokens?.refreshToken),
    organizationUrn: tokens?.organizationUrn ?? null,
    scopes: tokens?.scopes ?? [],
  })
})
