import { NextResponse } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { requireProjectOwnership } from '@/lib/server/projectOwnership'
import { AppError } from '@/lib/server/AppError'
import { parseHubspotEmails } from '@/lib/server/email/parseHubspotEmails'
import * as emailImportsRepo from '@/lib/server/firestore/emailImports.repo'

type Context = { params: Promise<{ projectId: string }> }

// The export is a few KB; this only guards against uploading the wrong file.
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

// GET /api/projects/:projectId/email-import — the stored HubSpot email
// export, or null when none has been uploaded.
export const GET = withApi<Context>(async (request, { params }) => {
  const { uid } = await requireAuth(request)
  const { projectId } = await params
  await requireProjectOwnership(uid, projectId)

  return NextResponse.json({ import: await emailImportsRepo.getImport(projectId) })
})

// POST /api/projects/:projectId/email-import — accepts HubSpot's email
// dashboard export (.csv) as multipart/form-data field "file" and replaces
// the stored one.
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
    throw new AppError(400, 'File is too large to be a HubSpot email export')
  }

  let parsed
  try {
    parsed = parseHubspotEmails(await file.text(), file.name)
  } catch (err) {
    throw new AppError(400, err instanceof Error ? err.message : 'Unable to read this file')
  }
  await emailImportsRepo.setImport(projectId, parsed)

  return NextResponse.json({ import: parsed }, { status: 201 })
})
