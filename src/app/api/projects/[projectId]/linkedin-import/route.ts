import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import { parseLinkedInExport } from '@/lib/server/linkedin/parseImport'
import * as linkedinImportsRepo from '@/lib/server/firestore/linkedinImports.repo'

type Context = { params: Promise<{ projectId: string }> }

// LinkedIn exports are small (a few hundred KB at most); this is just a
// sanity ceiling against an accidental wrong-file upload, not a real limit.
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

// GET /api/projects/:projectId/linkedin-import — the 4 currently-stored
// imports (followers/content/visitors/competitors), whichever have been
// uploaded so far.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const imports = await linkedinImportsRepo.listImports(projectId)
  return NextResponse.json({ imports })
})

// POST /api/projects/:projectId/linkedin-import — accepts one LinkedIn Page
// Analytics export (.xls/.xlsx) as multipart/form-data field "file",
// auto-detects which of the 4 export kinds it is, and replaces that kind's
// stored doc wholesale.
export const POST = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  const formData = await request.formData()
  const file = formData.get('file')
  if (!(file instanceof File)) {
    throw new AppError(400, 'Missing file upload (expected multipart/form-data field "file")')
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError(400, 'File is too large to be a LinkedIn Page Analytics export')
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const parsed = parseLinkedInExport(buffer)

  await linkedinImportsRepo.setImport(projectId, parsed.kind, parsed)

  return NextResponse.json({ import: parsed }, { status: 201 })
})
