// Route Handler equivalent of the old Express `asyncHandler` +
// `errorHandler` pair: wraps a handler so a thrown AppError (or any other
// error) becomes a properly-shaped JSON error response instead of an
// unhandled rejection / Next.js crashing the function.
import { NextResponse, type NextRequest } from 'next/server'
import { AppError } from './AppError'

type RouteHandler<Context> = (request: NextRequest, context: Context) => Promise<NextResponse>

const GENERIC_MESSAGE = 'Internal server error'

export function withApi<Context = { params: Promise<Record<string, string>> }>(
  handler: RouteHandler<Context>,
): RouteHandler<Context> {
  return async (request, context) => {
    try {
      return await handler(request, context)
    } catch (err) {
      const isAppError = err instanceof AppError
      const statusCode = isAppError ? err.statusCode : 500

      // Only an AppError's message is ours to show. Anything else (Firestore,
      // axios, gRPC, a JSON parse error…) can carry internal details, so the
      // browser gets a generic message and a reference id that matches the
      // server log line.
      const message = isAppError ? err.message || GENERIC_MESSAGE : GENERIC_MESSAGE

      // Only log server errors; expected 4xx AppErrors (bad input, not found,
      // forbidden) aren't worth the noise.
      const id = statusCode >= 500 ? crypto.randomUUID().slice(0, 8) : null
      if (id) console.error(`[api error ${id}] ${request.method} ${new URL(request.url).pathname}`, err)

      // Stack traces are only ever included outside production, and only
      // for 500s, so a deployed environment never leaks internal file
      // paths/implementation details to a client.
      const includeStack =
        statusCode >= 500 && (process.env.NODE_ENV || 'development') !== 'production' && err instanceof Error

      return NextResponse.json(
        {
          error: {
            message: id && !isAppError ? `${message} (ref ${id})` : message,
            ...(id ? { id } : {}),
            ...(includeStack ? { stack: (err as Error).stack } : {}),
          },
        },
        { status: statusCode },
      )
    }
  }
}
