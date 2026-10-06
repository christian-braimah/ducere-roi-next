// Zoom webinar lookups — calls into ./client.ts. Read-only: lists a host's
// webinars, fetches a single webinar's details, lists the account's past
// webinars, and works out their attendance.
import { addDays, addMonths, format, isValid, min, parseISO, subMonths } from 'date-fns'
import { AppError } from '../AppError'
import { isoDateInZone, REPORTING_TIME_ZONE } from '@/lib/monthRange'
import { createZoomClient, toZoomError } from './client'

// Whether the account-wide Zoom S2S OAuth app is configured.
export function isConfigured(): boolean {
  return Boolean(process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET)
}

// Zoom's max page size for GET /users/{userId}/webinars.
const WEBINAR_PAGE_SIZE = 300

export type WebinarListType = 'scheduled' | 'upcoming'

// GET /users/{userId}/webinars — every webinar scheduled by (or on behalf of)
// the host, following next_page_token until all pages are read. `userId` is a
// Zoom user ID or email; 'me' is the user who created the S2S OAuth app.
export async function listWebinars({ userId = 'me', type = 'scheduled' }: { userId?: string; type?: WebinarListType } = {}) {
  const client = await createZoomClient()
  const webinars: Record<string, unknown>[] = []
  let nextPageToken: string | undefined

  try {
    do {
      const { data } = await client.get(`/users/${encodeURIComponent(userId)}/webinars`, {
        params: { type, page_size: WEBINAR_PAGE_SIZE, next_page_token: nextPageToken },
      })
      webinars.push(...(data.webinars ?? []))
      nextPageToken = data.next_page_token || undefined
    } while (nextPageToken)
  } catch (err) {
    throw toZoomError(err)
  }

  return { webinars, totalRecords: webinars.length }
}

// GET /webinars/{webinarId} — a single webinar's details. `start_url` is
// dropped: it embeds the host's ZAK token, so anyone holding it could start
// the webinar as the host.
export async function getWebinar(webinarId: string) {
  const client = await createZoomClient()
  try {
    const { data } = await client.get(`/webinars/${encodeURIComponent(webinarId)}`)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { start_url, ...webinar } = data as Record<string, unknown>
    return webinar
  } catch (err) {
    throw toZoomError(err)
  }
}

// Zoom's max page size for GET /metrics/webinars.
const METRICS_PAGE_SIZE = 300
// The Dashboard only keeps the last six months.
const DASHBOARD_HISTORY_MONTHS = 6

// GET /metrics/webinars?type=past — every webinar that has ended on the
// account (all hosts) between `from` and `to` (YYYY-MM-DD, inclusive), from
// Zoom's Dashboard. /users/{userId}/webinars above drops webinars once they
// expire; this is where the rest of the history lives. Zoom caps each request
// at a one-month range, so the range is read one month at a time. Defaults to
// everything the Dashboard still has.
export async function listPastWebinars({ from, to }: { from?: string; to?: string } = {}) {
  // Two days inside the limit: tested against Zoom, a start date six months
  // (or six months + one day) ago is still rejected.
  const earliest = addDays(subMonths(new Date(), DASHBOARD_HISTORY_MONTHS), 2)
  const end = to ? parseDate(to, 'to') : new Date()
  const start = from ? parseDate(from, 'from') : earliest
  if (start > end) throw new AppError(400, '`from` must be on or before `to`')
  if (start < earliest) {
    throw new AppError(400, `Zoom only keeps the last six months of past webinars (from ${format(earliest, 'yyyy-MM-dd')})`)
  }

  const client = await createZoomClient()
  const webinars: Record<string, unknown>[] = []

  try {
    for (let windowStart = start; windowStart <= end; ) {
      const windowEnd = min([addDays(addMonths(windowStart, 1), -1), end])
      let nextPageToken: string | undefined
      do {
        const { data } = await client.get('/metrics/webinars', {
          params: {
            type: 'past',
            from: format(windowStart, 'yyyy-MM-dd'),
            to: format(windowEnd, 'yyyy-MM-dd'),
            page_size: METRICS_PAGE_SIZE,
            next_page_token: nextPageToken,
          },
        })
        webinars.push(...(data.webinars ?? []))
        nextPageToken = data.next_page_token || undefined
      } while (nextPageToken)
      windowStart = addDays(windowEnd, 1)
    }
  } catch (err) {
    throw toZoomError(err)
  }

  return {
    from: format(start, 'yyyy-MM-dd'),
    to: format(end, 'yyyy-MM-dd'),
    webinars,
    totalRecords: webinars.length,
  }
}

function parseDate(value: string, name: string): Date {
  const date = parseISO(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !isValid(date)) {
    throw new AppError(400, `Invalid ${name}: ${value} (expected YYYY-MM-DD)`)
  }
  return date
}

// A webinar's attendance. Counts only — attendee names and emails are read
// to count unique people, never returned.
export type WebinarAttendance = {
  id: string
  topic: string
  host: string | null
  startTime: string
  endTime: string | null
  /** Pacific calendar date the webinar ran on (YYYY-MM-DD). */
  date: string
  durationMinutes: number
  /** Zoom's participants_count: every join, so a rejoin counts twice. */
  joins: number
  /** Distinct attendees, by email (or name when Zoom has no email). */
  uniqueAttendees: number
  /** Minutes watched, summed over every attendee. */
  totalMinutes: number
  /** Smaller sessions of the same webinar that day — practice runs. Left out of the figures. */
  otherSessions: number
}

// Zoom wants a UUID double-encoded when it starts with '/' or contains '//'.
function encodeUuid(uuid: string): string {
  return uuid.startsWith('/') || uuid.includes('//') ? encodeURIComponent(encodeURIComponent(uuid)) : encodeURIComponent(uuid)
}

// Every past webinar the Dashboard still has (about six months), with its
// attendance. A practice session is a separate session of the same webinar
// ID on the same day, so only the best-attended session per webinar per day
// is counted.
export async function listWebinarAttendance() {
  const past = await listPastWebinars()

  const sessionsByWebinarDay = new Map<string, Record<string, unknown>[]>()
  for (const session of past.webinars) {
    const date = isoDateInZone(new Date(String(session.start_time)), REPORTING_TIME_ZONE)
    const key = `${session.id}|${date}`
    sessionsByWebinarDay.set(key, [...(sessionsByWebinarDay.get(key) ?? []), session])
  }

  const client = await createZoomClient()
  try {
    const webinars = await Promise.all(
      Array.from(sessionsByWebinarDay.values()).map((sessions) => {
        const main = sessions.reduce((best, s) => (Number(s.participants) > Number(best.participants) ? s : best))
        return readAttendance(client, encodeUuid(String(main.uuid)), sessions.length - 1)
      }),
    )
    webinars.sort((a, b) => b.startTime.localeCompare(a.startTime))
    return { availableFrom: past.from, webinars }
  } catch (err) {
    throw toZoomError(err)
  }
}

// Attendance for one webinar by its ID, for webinars older than the
// Dashboard keeps — the webinar report reaches further back. Uses the
// webinar's latest session, so a practice run after the live event would be
// picked instead; there's no way to tell them apart by ID alone.
export async function getWebinarAttendanceById(webinarId: string): Promise<WebinarAttendance> {
  const client = await createZoomClient()
  try {
    return await readAttendance(client, encodeURIComponent(webinarId), 0)
  } catch (err) {
    throw toZoomError(err)
  }
}

// From the webinar report (report:read:webinar:admin) and the attendee list
// (webinar:read:list_past_participants:admin). `ref` is an encoded webinar
// ID or session UUID.
async function readAttendance(
  client: Awaited<ReturnType<typeof createZoomClient>>,
  ref: string,
  otherSessions: number,
): Promise<WebinarAttendance> {
  const [{ data: report }, attendees] = await Promise.all([
    client.get(`/report/webinars/${ref}`),
    countUniqueAttendees(client, ref),
  ])
  return {
    id: String(report.id),
    topic: report.topic,
    host: report.user_name || null,
    startTime: report.start_time,
    endTime: report.end_time || null,
    date: isoDateInZone(new Date(report.start_time), REPORTING_TIME_ZONE),
    durationMinutes: report.duration ?? 0,
    joins: report.participants_count ?? 0,
    uniqueAttendees: attendees,
    totalMinutes: report.total_minutes ?? 0,
    otherSessions,
  }
}

async function countUniqueAttendees(client: Awaited<ReturnType<typeof createZoomClient>>, ref: string): Promise<number> {
  const people = new Set<string>()
  let nextPageToken: string | undefined
  do {
    const { data } = await client.get(`/past_webinars/${ref}/participants`, {
      params: { page_size: WEBINAR_PAGE_SIZE, next_page_token: nextPageToken },
    })
    for (const p of data.participants ?? []) {
      people.add(String(p.user_email || p.name || p.id || '').trim().toLowerCase())
    }
    nextPageToken = data.next_page_token || undefined
  } while (nextPageToken)
  people.delete('')
  return people.size
}
