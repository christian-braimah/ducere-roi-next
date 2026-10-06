import { apiFetch } from './apiClient'

export type WebinarAttendance = {
  id: string
  host: string | null
  startTime: string
  endTime: string | null
  durationMinutes: number
  /** Zoom's count of every join, so a rejoin counts twice. */
  joins: number
  uniqueAttendees: number
  totalMinutes: number
  /** Practice sessions left out of the figures. */
  otherSessions: number
}

export type Webinar = {
  title: string
  /** Pacific calendar date (YYYY-MM-DD). */
  date: string
  description: string | null
  coverImageUrl: string | null
  /** The replay page on ducerewealth.com; null when there's no video there. */
  pageUrl: string | null
  /** Null when Zoom has no attendance for it. */
  attendance: WebinarAttendance | null
}

export type WebinarsResponse = {
  /** Newest first. */
  webinars: Webinar[]
  /** A source (website or Zoom) that couldn't be read. */
  notices: string[]
}

// GET /api/webinars
export function getWebinars(idToken: string): Promise<WebinarsResponse> {
  return apiFetch<WebinarsResponse>('/api/webinars', idToken)
}
