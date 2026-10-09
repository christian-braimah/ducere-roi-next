// The Webinars page's data: the website's webinar videos (Webflow — title,
// cover, description, replay link, and the full history) joined with Zoom's
// attendance (only about six months back, unless the video has a Zoom
// webinar ID). Either source failing still shows the other, with a notice.
import { listWebinarVideos, type WebinarVideo } from './webflow/videos.service'
import { getWebinarAttendanceById, listWebinarAttendance, type WebinarAttendance } from './zoom/zoom.service'
import { upstreamReason } from './upstreamReason'

export type Webinar = {
  title: string
  /** Pacific calendar date (YYYY-MM-DD). */
  date: string
  description: string | null
  coverImageUrl: string | null
  /** The replay page on the website; null for a webinar with no video there. */
  pageUrl: string | null
  /** Null when Zoom has no attendance for it (e.g. hosted on another Zoom account). */
  attendance: Omit<WebinarAttendance, 'topic' | 'date'> | null
}

export async function listWebinars() {
  const [videosResult, zoomResult] = await Promise.allSettled([listWebinarVideos(), listWebinarAttendance()])
  const notices: string[] = []
  const videos = videosResult.status === 'fulfilled' ? videosResult.value : []
  if (videosResult.status === 'rejected') notices.push(`Website videos unavailable: ${reason(videosResult.reason)}`)
  const zoom = zoomResult.status === 'fulfilled' ? zoomResult.value.webinars : []
  if (zoomResult.status === 'rejected') notices.push(`Zoom attendance unavailable: ${reason(zoomResult.reason)}`)

  const unmatchedZoom = new Set(zoom)
  const webinars: Webinar[] = await Promise.all(
    videos.map(async (video) => {
      const match =
        zoom.find((z) => video.zoomWebinarId && z.id === video.zoomWebinarId) ?? zoom.find((z) => z.date === video.date)
      if (match) unmatchedZoom.delete(match)
      return fromVideo(video, match ?? (await olderAttendance(video, notices)))
    }),
  )
  // Zoom webinars with no video on the website yet.
  for (const z of unmatchedZoom) {
    webinars.push({ title: z.topic, date: z.date, description: null, coverImageUrl: null, pageUrl: null, attendance: attendanceOf(z) })
  }

  webinars.sort((a, b) => b.date.localeCompare(a.date))
  return { webinars, notices }
}

// A video older than Zoom's Dashboard window only gets attendance if the
// CMS gives its Zoom webinar ID.
async function olderAttendance(video: WebinarVideo, notices: string[]): Promise<WebinarAttendance | null> {
  if (!video.zoomWebinarId) return null
  try {
    return await getWebinarAttendanceById(video.zoomWebinarId)
  } catch (err) {
    notices.push(`Zoom attendance unavailable for "${video.title}": ${reason(err)}`)
    return null
  }
}

function fromVideo(video: WebinarVideo, attendance: WebinarAttendance | null): Webinar {
  return {
    title: video.title,
    date: video.date,
    description: video.description,
    coverImageUrl: video.coverImageUrl,
    pageUrl: video.pageUrl,
    attendance: attendance ? attendanceOf(attendance) : null,
  }
}

function attendanceOf(z: WebinarAttendance): Webinar['attendance'] {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { topic, date, ...rest } = z
  return rest
}

// A safe reason for a notice shown on the page; the full error is logged.
function reason(err: unknown): string {
  console.error('Webinars:', err)
  return upstreamReason(err)
}
