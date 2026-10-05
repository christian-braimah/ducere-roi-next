import { format, parseISO } from 'date-fns'

// The BigQuery Google Ads export only holds the days since the transfer was
// set up (or backfilled to). Spend outside that window isn't zero, it's
// unknown, so figures for ranges reaching before it are flagged rather
// than shown as a confident total.

export type Coverage = { from: string; to: string }

/** 'all' when the export covers the whole range; 'part' when the range starts before it; 'none' when it ends before it. */
export function coverageOf(range: { from: string; to: string }, coverage: Coverage | null): 'all' | 'part' | 'none' {
  if (!coverage) return 'all'
  if (range.to < coverage.from) return 'none'
  return range.from < coverage.from ? 'part' : 'all'
}

function display(iso: string): string {
  return format(parseISO(iso), 'MMM-dd-yyyy')
}

export function partialCoverageNote(coverage: Coverage): string {
  return `Google Ads data from ${display(coverage.from)} only`
}

export function noCoverageNote(coverage: Coverage): string {
  return `No Google Ads data before ${display(coverage.from)}`
}
