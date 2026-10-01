// SEO preview (Open Graph title, description and image) for a page on the
// firm's own website, for the Website page's hover cards. GA4 only knows a
// page's title and path, so the rest is read from the page's own <meta>
// tags. Only the firm's site is ever fetched: an endpoint that fetches any
// URL it's given would let anyone use this server to probe other hosts.

const ALLOWED_HOSTS = ['ducerewealth.com']
const TIMEOUT_MS = 5_000
const MAX_REDIRECTS = 3
const MAX_HTML_BYTES = 512 * 1024
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
// A failed fetch is retried sooner, in case the site was briefly down.
const FAILURE_TTL_MS = 10 * 60 * 1000
const MAX_CACHE_ENTRIES = 500

export type LinkPreview = {
  url: string
  title: string | null
  description: string | null
  image: string | null
  siteName: string | null
}

const cache = new Map<string, { expires: number; preview: LinkPreview | null }>()

export function isAllowedUrl(raw: string): URL | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password || (url.port && url.port !== '443' && url.port !== '80')) return null
  const host = url.hostname.toLowerCase()
  return ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? url : null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : match
    }
    return ENTITIES[code.toLowerCase()] ?? match
  })
}

function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return match ? (match[2] ?? match[3] ?? match[4] ?? null) : null
}

// Reads the <meta> tags from the page's <head>. Regex rather than a DOM
// parser: only a handful of well-known tags are needed.
export function parsePreview(html: string, pageUrl: string): LinkPreview {
  const head = html.split(/<\/head>/i)[0]
  const meta = new Map<string, string>()
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, 'property') ?? attr(tag, 'name'))?.toLowerCase()
    const content = attr(tag, 'content')
    if (key && content != null && !meta.has(key)) meta.set(key, decodeEntities(content).trim())
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const pick = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? null

  const rawImage = pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')
  let image: string | null = null
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, pageUrl)
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') image = resolved.toString()
    } catch {
      image = null
    }
  }

  return {
    url: pageUrl,
    title: pick('og:title', 'twitter:title') ?? (titleTag ? decodeEntities(titleTag).trim() || null : null),
    description: pick('og:description', 'twitter:description', 'description'),
    image,
    siteName: pick('og:site_name'),
  }
}

// Follows redirects by hand so every hop is checked against the allowlist.
async function fetchHtml(start: URL): Promise<{ html: string; finalUrl: string } | null> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { Accept: 'text/html', 'User-Agent': 'DucereMarketingPerformance/1.0 (link preview)' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      const next = location ? isAllowedUrl(new URL(location, url).toString()) : null
      if (!next) return null
      url = next
      continue
    }
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) return null
    const html = (await response.text()).slice(0, MAX_HTML_BYTES)
    return { html, finalUrl: url.toString() }
  }
  return null
}

export async function getLinkPreview(url: URL): Promise<LinkPreview | null> {
  const key = url.toString()
  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) return cached.preview

  let preview: LinkPreview | null = null
  try {
    const page = await fetchHtml(url)
    preview = page ? parsePreview(page.html, page.finalUrl) : null
  } catch (err) {
    console.error(`Link preview: fetching ${key} failed`, err instanceof Error ? err.message : err)
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value as string)
  cache.set(key, { expires: Date.now() + (preview ? CACHE_TTL_MS : FAILURE_TTL_MS), preview })
  return preview
}
