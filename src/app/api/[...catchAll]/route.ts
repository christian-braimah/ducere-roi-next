import { withApi } from '@/lib/server/withApi'
import { AppError } from '@/lib/server/AppError'

// Catches any /api/* request that didn't match a more specific route file
// above (Next.js always prefers a specific match over a catch-all) and
// turns it into the same JSON 404 shape every other error on this API uses,
// instead of Next's default HTML "page not found" response.
const notFound = withApi<{ params: Promise<{ catchAll: string[] }> }>(async (request) => {
  const { pathname } = new URL(request.url)
  throw new AppError(404, `Not found: ${request.method} ${pathname}`)
})

export const GET = notFound
export const POST = notFound
export const PUT = notFound
export const PATCH = notFound
export const DELETE = notFound
