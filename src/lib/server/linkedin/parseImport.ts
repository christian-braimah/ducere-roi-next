// Parses LinkedIn Page Analytics exports (Followers / Content / Visitors /
// Competitors — the .xls/.xlsx files a Page admin downloads from LinkedIn's
// own "Analytics" tab) into normalized JSON. This is a manual-upload
// stopgap for real follower/content/visitor data while the LinkedIn API
// app ("Community Management API") is still pending LinkedIn's review —
// see AppShell/SocialPage for the eventual live-API replacement.
//
// Column names/sheet layout below were verified against real exports (not
// LinkedIn's docs, which don't cover the export format at all) — see git
// history on this file if LinkedIn changes their export shape.
import * as XLSX from 'xlsx'
import { AppError } from '../AppError'

export type LinkedInDailyRow = { date: string; [key: string]: unknown }

// Where a stored import came from: a .xls a person uploaded, or a live
// Community Management API sync (linkedin/sync.service.ts) writing the same
// shape into the same doc. Optional because docs written before the API
// sync existed have no marker; absent means 'upload'.
export type ImportSource = 'upload' | 'api'

export type LinkedInBreakdownRow = { label: string; count: number }

export type FollowersImport = {
  source?: ImportSource
  kind: 'followers'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  breakdowns: Record<string, LinkedInBreakdownRow[]>
}

export type ContentImport = {
  source?: ImportSource
  kind: 'content'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  posts: Array<Record<string, unknown>>
}

export type VisitorsImport = {
  source?: ImportSource
  kind: 'visitors'
  uploadedAt: string
  daily: LinkedInDailyRow[]
  breakdowns: Record<string, LinkedInBreakdownRow[]>
}

export type CompetitorsImport = {
  kind: 'competitors'
  uploadedAt: string
  periodStart: string | null
  periodEnd: string | null
  rows: Array<Record<string, unknown>>
}

export type LinkedInImport = FollowersImport | ContentImport | VisitorsImport | CompetitorsImport

// Converts a LinkedIn export column header ("Impressions (organic)",
// "Auto-invited followers", "Click through rate (CTR)") into a camelCase
// object key (impressionsOrganic, autoInvitedFollowers, clickThroughRateCtr).
// Deliberately permissive about punctuation (®, parens, hyphens) since
// LinkedIn's own headers aren't consistent about it.
function toCamelKey(header: string): string {
  const words = String(header)
    .replace(/[®™()]/g, ' ')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
  if (words.length === 0) return 'value'
  return words.map((word, i) => (i === 0 ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1).toLowerCase())).join('')
}

// LinkedIn exports dates as plain 'MM/DD/YYYY' text cells (verified via
// SheetJS with cellDates: true — they still come back as strings, not
// Date objects), converted here to 'YYYY-MM-DD' to match every other
// date-range field in this app.
function toIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!match) return null
  const [, month, day, year] = match
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

// Reads a sheet as a generic array of camelCased-key row objects, given the
// 0-indexed row the real column headers are on (most sheets: 0; the
// Content export's sheets have a leading description sentence in row 0, so
// their real headers are row 1).
function parseTable(sheet: XLSX.WorkSheet, headerRow: number): Array<Record<string, unknown>> {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, blankrows: false })
  const headers = (rows[headerRow] ?? []).map((cell) => toCamelKey(String(cell ?? '')))

  return rows.slice(headerRow + 1).map((row) => {
    const record: Record<string, unknown> = {}
    headers.forEach((key, i) => {
      record[key] = row[i] ?? null
    })
    return record
  })
}

// Breakdown sheets (Location, Job function, Seniority, Industry, Company
// size) are all the same 2-column shape regardless of what the count
// column is literally called ("Total followers" on the Followers export,
// "Total views" on the Visitors export) — normalized here to {label, count}
// so callers don't need to know which export they came from.
function parseBreakdownSheet(sheet: XLSX.WorkSheet): LinkedInBreakdownRow[] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, blankrows: false })
  return rows.slice(1).map((row) => ({
    label: String(row[0] ?? ''),
    count: Number(row[1]) || 0,
  }))
}

function parseDailyTable(sheet: XLSX.WorkSheet, headerRow: number): LinkedInDailyRow[] {
  return parseTable(sheet, headerRow).map((record) => ({
    ...record,
    date: toIsoDate(record.date) ?? String(record.date ?? ''),
  }))
}

// LinkedIn's "Post link" column points at the public post URL, which
// embeds the post's activity ID (urn:li:activity:<digits>) — used as a
// stable doc-free identifier for posts across re-uploads. Falls back to a
// title+date composite for the rare post with a malformed/missing link
// rather than throwing.
function derivePostId(post: Record<string, unknown>): string {
  const link = typeof post.postLink === 'string' ? post.postLink : ''
  const match = link.match(/activity[:-](\d+)/)
  if (match) return match[1]
  return `${String(post.createdDate ?? '')}-${String(post.postTitle ?? '').slice(0, 40)}`
}

function parseFollowers(workbook: XLSX.WorkBook): FollowersImport {
  const breakdowns: Record<string, LinkedInBreakdownRow[]> = {}
  for (const name of workbook.SheetNames) {
    if (name === 'New followers') continue
    breakdowns[toCamelKey(name)] = parseBreakdownSheet(workbook.Sheets[name])
  }

  return {
    kind: 'followers',
    source: 'upload',
    uploadedAt: new Date().toISOString(),
    daily: parseDailyTable(workbook.Sheets['New followers'], 0),
    breakdowns,
  }
}

function parseVisitors(workbook: XLSX.WorkBook): VisitorsImport {
  const breakdowns: Record<string, LinkedInBreakdownRow[]> = {}
  for (const name of workbook.SheetNames) {
    if (name === 'Visitor metrics') continue
    breakdowns[toCamelKey(name)] = parseBreakdownSheet(workbook.Sheets[name])
  }

  return {
    kind: 'visitors',
    source: 'upload',
    uploadedAt: new Date().toISOString(),
    daily: parseDailyTable(workbook.Sheets['Visitor metrics'], 0),
    breakdowns,
  }
}

function parseContent(workbook: XLSX.WorkBook): ContentImport {
  // Both sheets have a one-cell description sentence in row 0; real
  // headers are row 1.
  const daily = parseDailyTable(workbook.Sheets['Metrics'], 1)
  const posts = parseTable(workbook.Sheets['All posts'], 1).map((post) => ({
    ...post,
    id: derivePostId(post),
    createdDate: toIsoDate(post.createdDate) ?? (post.createdDate != null ? String(post.createdDate) : null),
  }))

  return { kind: 'content', source: 'upload', uploadedAt: new Date().toISOString(), daily, posts }
}

function parseCompetitors(workbook: XLSX.WorkBook): CompetitorsImport {
  const sheet = workbook.Sheets['COMPETITORS']
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, blankrows: false })
  // Row 0 is a period-range pair (e.g. "9/20/2025", "9/19/2026"), not
  // column headers — real headers are row 1.
  const periodStart = typeof rawRows[0]?.[0] === 'string' ? rawRows[0][0] : null
  const periodEnd = typeof rawRows[0]?.[1] === 'string' ? rawRows[0][1] : null

  return {
    kind: 'competitors',
    uploadedAt: new Date().toISOString(),
    periodStart,
    periodEnd,
    rows: parseTable(sheet, 1),
  }
}

// Auto-detects which of the 4 LinkedIn export kinds a file is by its sheet
// names, rather than requiring the uploader to say which type they're
// giving us — each export has one sheet name unique to that kind.
export function parseLinkedInExport(buffer: Buffer): LinkedInImport {
  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true })
  } catch {
    throw new AppError(400, 'Could not read this file — expected a .xls or .xlsx export from LinkedIn Page Analytics.')
  }

  const sheetNames = new Set(workbook.SheetNames)

  if (sheetNames.has('New followers')) return parseFollowers(workbook)
  if (sheetNames.has('Visitor metrics')) return parseVisitors(workbook)
  if (sheetNames.has('All posts')) return parseContent(workbook)
  if (sheetNames.has('COMPETITORS')) return parseCompetitors(workbook)

  throw new AppError(
    400,
    'Unrecognized LinkedIn export — expected a Followers, Visitors, Content, or Competitors export downloaded from LinkedIn Page Analytics.',
  )
}
