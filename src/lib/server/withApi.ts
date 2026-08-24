// Route Handler equivalent of the old Express `asyncHandler` +
// `errorHandler` pair: wraps a handler so a thrown AppError (or any other
// error) becomes a properly-shaped JSON error response instead of an
// unhandled rejection / Next.js crashing the function.
import { NextResponse, type NextRequest } from 'next/server'
import { AppError } from './AppError'

type RouteHandler<Context> = (request: NextRequest, context: Context) => Promise<NextResponse>

export function withApi<Context = { params: Promise<Record<string, string>> }>(
  handler: RouteHandler<Context>,
): RouteHandler<Context> {
  return async (request, context) => {
    try {
      return await handler(request, context)
    } catch (err) {
      const statusCode = err instanceof AppError ? err.statusCode : 500
      const message = err instanceof Error ? err.message : 'Internal server error'

      if (statusCode >= 500) {
        // Only log unexpected server errors — expected 4xx AppErrors (bad
        // input, not found, forbidden) aren't worth the noise.
        console.error(err)
      }

      // Stack traces are only ever included outside production, and only
      // for 500s, so a deployed environment never leaks internal file
      // paths/implementation details to a client.
      const includeStack =
        statusCode >= 500 && (process.env.NODE_ENV || 'development') !== 'production' && err instanceof Error

      return NextResponse.json(
        {
          error: {
            message: message || 'Internal server error',
            ...(includeStack ? { stack: (err as Error).stack } : {}),
          },
        },
        { status: statusCode },
      )
    }
  }
}
