// Period figures and comparisons for the Webinars page. The
// list of webinars comes from the website and is complete; attendance comes
// from Zoom and is missing for some (older than Zoom keeps, or hosted on
// another Zoom account), so attendance figures cover only the webinars that
// have it.
import { comparablePreviousRange, comparisonLabel, type MonthRange } from './monthRange'

export type WebinarRow = {
  date: string
  attendance: { uniqueAttendees: number; totalMinutes: number } | null
}

export type WebinarTotals = {
  webinars: number
  /** Webinars without Zoom attendance. */
  missingAttendance: number
  /** Null when no webinar in the period has attendance. */
  attendees: number | null
  avgAttendees: number | null
  /** Minutes watched per attendee. */
  avgMinutesWatched: number | null
}

export function webinarTotals(webinars: WebinarRow[]): WebinarTotals {
  const attended = webinars.flatMap((w) => (w.attendance ? [w.attendance] : []))
  const attendees = attended.reduce((sum, a) => sum + a.uniqueAttendees, 0)
  const minutes = attended.reduce((sum, a) => sum + a.totalMinutes, 0)
  return {
    webinars: webinars.length,
    missingAttendance: webinars.length - attended.length,
    attendees: attended.length > 0 ? attendees : null,
    avgAttendees: attended.length > 0 ? attendees / attended.length : null,
    avgMinutesWatched: attendees > 0 ? minutes / attendees : null,
  }
}

export function webinarsBetween<T extends WebinarRow>(webinars: T[], from: string, to: string): T[] {
  return webinars.filter((w) => w.date >= from && w.date <= to)
}

export type WebinarPeriod = {
  current: WebinarTotals
  previous: WebinarTotals | null
  /** "vs Q2 2026", when there's a comparison. */
  comparedWith: string | null
}

export function webinarPeriod(webinars: WebinarRow[], range: MonthRange, today: string): WebinarPeriod {
  const current = webinarTotals(webinarsBetween(webinars, range.from, range.to))
  const previousRange = comparablePreviousRange(range.from, range.to, today)
  const previous = previousRange ? webinarTotals(webinarsBetween(webinars, previousRange.from, previousRange.to)) : null
  return { current, previous, comparedWith: previous ? comparisonLabel(range, today) : null }
}
