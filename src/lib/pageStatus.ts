// What a data page (Website, Advertising) shows for its main query: its
// skeleton, the "connect" card, an error, or the figures. Kept free of
// imports so the tests can load it directly.
export type PageStatus = 'loading' | 'not-connected' | 'loaded' | 'error'

export function pageStatus(query: { isPending: boolean; isFetching: boolean; error: unknown }): PageStatus {
  // A retry after an error (Apply) shows the skeleton again, as a reload did.
  if (query.error && !query.isFetching) return isNotConnected(query.error) ? 'not-connected' : 'error'
  if (query.isPending || query.error) return 'loading'
  return 'loaded'
}

export function isNotConnected(error: unknown): boolean {
  return error instanceof Error && error.message.toLowerCase().includes('not connected')
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

// Whether Apply on the range already shown should ask again: only when the
// last read failed, never succeeded, or has gone stale (older than the
// query's staleTime). Picking a quick period already loads it, so Apply
// straight after it asks nothing.
export function needsReload(
  query: { isError: boolean; dataUpdatedAt: number },
  now: number,
  staleTimeMs: number,
): boolean {
  return query.isError || query.dataUpdatedAt === 0 || now - query.dataUpdatedAt >= staleTimeMs
}
