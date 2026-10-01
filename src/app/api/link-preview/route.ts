import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { AppError } from '@/lib/server/AppError'
import { getLinkPreview, isAllowedUrl } from '@/lib/server/linkPreview'

// GET /api/link-preview?url=https://ducerewealth.com/...
// The page's SEO title, description and image, for the Website page's hover
// cards. `preview` is null when the page has none or couldn't be read.
export const GET = withApi(async (request: NextRequest) => {
  await requireAuth(request)

  const raw = new URL(request.url).searchParams.get('url') ?? ''
  const url = isAllowedUrl(raw)
  if (!url) throw new AppError(400, 'Previews are only available for pages on the firm’s website')

  return NextResponse.json({ preview: await getLinkPreview(url) })
})
