import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as sourceMappingsRepo from '@/lib/server/firestore/sourceMappings.repo'

type Context = { params: Promise<{ projectId: string; mappingId: string }> }

// DELETE /api/projects/:projectId/source-mappings/:mappingId — checks
// existence first so a delete of an already-gone/invalid mappingId returns
// a clean 404 rather than a silent no-op.
export const DELETE = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId, mappingId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const existing = await sourceMappingsRepo.getSourceMapping(project.id, mappingId)
  if (!existing) {
    throw new AppError(404, 'Source mapping not found')
  }

  await sourceMappingsRepo.deleteSourceMapping(project.id, mappingId)
  return new NextResponse(null, { status: 204 })
})
