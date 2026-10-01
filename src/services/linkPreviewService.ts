import { apiFetch } from './apiClient'

export type LinkPreview = {
  url: string
  title: string | null
  description: string | null
  image: string | null
  siteName: string | null
}

// One request per URL per page load: hovering the same link again, or the
// same page appearing in several places, reuses the first answer.
const requests = new Map<string, Promise<LinkPreview | null>>()

// GET /api/link-preview — the page's SEO title, description and image.
export function getLinkPreview(idToken: string, url: string): Promise<LinkPreview | null> {
  let request = requests.get(url)
  if (!request) {
    request = apiFetch<{ preview: LinkPreview | null }>(
      `/api/link-preview?url=${encodeURIComponent(url)}`,
      idToken,
    ).then((body) => body.preview)
    request.catch(() => requests.delete(url))
    requests.set(url, request)
  }
  return request
}
