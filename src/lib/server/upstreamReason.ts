// A short, safe description of why a call to a third-party service (HubSpot,
// BigQuery, GA4, Zoom, Webflow) failed, for text shown in the browser.
// Upstream error messages can carry request details, account ids or internal
// hostnames, so they're logged on the server and never shown; this keeps
// just the kind of failure.
import type { AppError } from './AppError'

// Structural rather than `instanceof AppError`, so this module has no runtime
// imports and can be unit-tested directly with node --test.
function isAppError(err: unknown): err is AppError {
  return err instanceof Error && typeof (err as { statusCode?: unknown }).statusCode === 'number'
}

// gRPC status codes (GA4 Data API, Firestore) that map onto the reasons below.
const GRPC_DEADLINE_EXCEEDED = 4
const GRPC_PERMISSION_DENIED = 7
const GRPC_RESOURCE_EXHAUSTED = 8
const GRPC_UNAVAILABLE = 14
const GRPC_UNAUTHENTICATED = 16

const TIMEOUT_CODES = ['ECONNABORTED', 'ETIMEDOUT', 'ESOCKETTIMEDOUT']

type ErrorShape = {
  name?: unknown
  code?: unknown
  status?: unknown
  response?: { status?: unknown }
}

function reasonForHttpStatus(status: number): string | null {
  if (status === 401 || status === 403) return 'access denied'
  if (status === 404) return 'not found'
  if (status === 429) return 'rate limited'
  if (status === 408 || status === 504) return 'timed out'
  if (status >= 500) return 'service unavailable'
  return null
}

function reasonForGrpcCode(code: number): string | null {
  if (code === GRPC_UNAUTHENTICATED || code === GRPC_PERMISSION_DENIED) return 'access denied'
  if (code === GRPC_RESOURCE_EXHAUSTED) return 'rate limited'
  if (code === GRPC_DEADLINE_EXCEEDED) return 'timed out'
  if (code === GRPC_UNAVAILABLE) return 'service unavailable'
  return null
}

export function upstreamReason(err: unknown): string {
  if (isAppError(err)) {
    if (err.upstreamStatus !== undefined) return reasonForHttpStatus(err.upstreamStatus) ?? 'request failed'
    // Our own message (e.g. "Zoom is not configured …"), safe to show.
    return err.message
  }
  if (!err || typeof err !== 'object') return 'request failed'
  const e = err as ErrorShape

  // axios: the upstream HTTP status, or a timeout code with no response.
  if (typeof e.response?.status === 'number') return reasonForHttpStatus(e.response.status) ?? 'request failed'
  if (typeof e.code === 'string' && TIMEOUT_CODES.includes(e.code)) return 'timed out'
  if (e.name === 'TimeoutError') return 'timed out'

  // google-gax / gaxios (GA4, BigQuery): a numeric `code` that's either a
  // gRPC status (< 100) or an HTTP status.
  const code = typeof e.code === 'number' ? e.code : typeof e.status === 'number' ? e.status : null
  if (code !== null) {
    return (code < 100 ? reasonForGrpcCode(code) : reasonForHttpStatus(code)) ?? 'request failed'
  }
  return 'request failed'
}
