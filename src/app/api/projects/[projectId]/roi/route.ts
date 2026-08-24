import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import * as costsRepo from '@/lib/server/firestore/costs.repo'
import * as returnsRepo from '@/lib/server/firestore/returns.repo'
import { computeRoi } from '@/lib/server/roi.service'

type Context = { params: Promise<{ projectId: string }> }

// GET /api/projects/:projectId/roi?from=&to=
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const { searchParams } = new URL(request.url)
  const from = searchParams.get('from') ?? undefined
  const to = searchParams.get('to') ?? undefined

  const [costs, returns] = await Promise.all([
    costsRepo.list(project.id, { from, to }),
    returnsRepo.list(project.id, { from, to }),
  ])

  return NextResponse.json(computeRoi(costs, returns))
})
