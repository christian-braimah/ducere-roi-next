// The website's (ducerewealth.com) Videos CMS collection — the published
// webinar replays, with their cover image, description and event date.
// Read-only, live (published) items only.
import { createWebflowClient, toWebflowError } from './client'

const VIDEOS_COLLECTION_ID = '68f2c31ce3a8e89ce3b512df'
const SITE_URL = 'https://www.ducerewealth.com'
// The Category option a video must have to count as a webinar.
const WEBINAR_CATEGORY = 'Webinar'
// Webflow's max page size for collection items.
const PAGE_LIMIT = 100

export type WebinarVideo = {
  title: string
  description: string | null
  coverImageUrl: string | null
  /** Event date (YYYY-MM-DD), as entered in the CMS. */
  date: string
  /** The replay page on the website. */
  pageUrl: string
  /**
   * The webinar's Zoom ID, when the collection has a `zoom-webinar-id` field
   * and it's filled in. Lets attendance be found for webinars older than
   * Zoom's six-month Dashboard window.
   */
  zoomWebinarId: string | null
}

type CollectionField = { slug: string; validations?: { options?: { id: string; name: string }[] } }

export async function listWebinarVideos(): Promise<WebinarVideo[]> {
  const client = createWebflowClient()
  try {
    const { data: collection } = await client.get(`/collections/${VIDEOS_COLLECTION_ID}`)
    const categoryOptions = (collection.fields as CollectionField[]).find((f) => f.slug === 'category')?.validations?.options
    const webinarCategoryId = categoryOptions?.find((o) => o.name === WEBINAR_CATEGORY)?.id

    const items: { fieldData: Record<string, unknown> }[] = []
    let offset = 0
    let total = 0
    do {
      const { data } = await client.get(`/collections/${VIDEOS_COLLECTION_ID}/items/live`, {
        params: { limit: PAGE_LIMIT, offset },
      })
      items.push(...data.items)
      total = data.pagination?.total ?? items.length
      offset += PAGE_LIMIT
    } while (offset < total)

    return items
      .map((item) => item.fieldData)
      .filter((d) => !webinarCategoryId || d.category === webinarCategoryId)
      .filter((d) => typeof d['event-date'] === 'string')
      .map((d) => ({
        title: String(d.name),
        description: (d['meta-description'] as string | null) || null,
        coverImageUrl: (d['display-image'] as { url?: string } | null)?.url || null,
        // A date-only CMS field, stored as UTC midnight of that day.
        date: String(d['event-date']).slice(0, 10),
        pageUrl: `${SITE_URL}/videos/${d.slug}`,
        zoomWebinarId: d['zoom-webinar-id'] ? String(d['zoom-webinar-id']).replace(/\D/g, '') || null : null,
      }))
  } catch (err) {
    throw toWebflowError(err)
  }
}
