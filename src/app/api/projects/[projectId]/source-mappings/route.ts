import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import * as sourceMappingsRepo from '@/lib/server/firestore/sourceMappings.repo'

type Context = { params: Promise<{ projectId: string }> }

const createSchema = z.object({
  provider: z.enum(['hubspot', 'linkedin']),
  externalId: z.string().min(1),
  externalType: z.string().min(1),
})

// GET /api/projects/:projectId/source-mappings
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const mappings = await sourceMappingsRepo.listSourceMappings(project.id)
  return NextResponse.json({ mappings })
})

// POST /api/projects/:projectId/source-mappings — validates the body
// against the known provider enum before writing, so a bad/unsupported
// provider name never ends up stored and later silently ignored by sync
// code.
export const POST = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  const project = await requireProjectOwnership(uid, projectId)

  const parsed = createSchema.safeParse(await request.json())
  if (!parsed.success) {
    throw new AppError(400, 'provider, externalId, and externalType are required')
  }

  const mapping = await sourceMappingsRepo.createSourceMapping(project.id, parsed.data)
  return NextResponse.json({ mapping }, { status: 201 })
})
