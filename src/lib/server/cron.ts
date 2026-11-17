// Plumbing shared by the scheduled jobs under app/api/cron/*. Kept free of
// Next.js and Firestore imports so the rules below can be tested on their
// own, without standing up a request.
import { timingSafeEqual } from 'node:crypto'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The date window a scheduled sync pulls, ending today. Each sync replaces
 * the stored data wholesale rather than topping it up, so the window is the
 * whole span worth keeping — never just the days since the last run.
 */
export function syncWindow(today: string, days: number): { from: string; to: string } {
  const to = Date.parse(`${today}T00:00:00.000Z`)
  return { from: new Date(to - days * DAY_MS).toISOString().slice(0, 10), to: today }
}

/**
 * Whether a presented secret matches the configured one, compared in
 * constant time so repeated attempts can't recover it by timing the
 * rejections. An empty expected secret never matches: a job with no secret
 * configured must refuse, not run open to anyone who finds the URL.
 */
export function secretMatches(presented: string, expected: string): boolean {
  if (!expected || presented.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(presented), Buffer.from(expected))
}

/** The bearer token on a request, or '' when the header is absent or malformed. */
export function bearerToken(authorizationHeader: string | null): string {
  const header = authorizationHeader ?? ''
  return header.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''
}
