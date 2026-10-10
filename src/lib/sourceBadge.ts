// The Overview header's source badges ("GA4: connected"). They show whether
// each live source is connected (GET /api/integrations/:provider/sync-status),
// not whether its data loaded: fetching a source's full figures just for a
// badge cost a Website and a Social page load on every Overview visit.
export type SourceBadgeTone = 'neutral' | 'positive' | 'caution'

export type SourceStatusQuery = {
  isPending: boolean
  isError: boolean
  data?: { connected: boolean } | null
}

export type SourceBadge = { text: string; tone: SourceBadgeTone; dot: boolean }

export function sourceBadge(label: string, query: SourceStatusQuery): SourceBadge {
  if (query.isError) return { text: `${label}: unavailable`, tone: 'caution', dot: true }
  if (query.isPending || !query.data) return { text: `${label}: checking`, tone: 'neutral', dot: false }
  return query.data.connected
    ? { text: `${label}: connected`, tone: 'positive', dot: true }
    : { text: `${label}: not connected`, tone: 'caution', dot: true }
}
