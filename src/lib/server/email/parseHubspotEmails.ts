// Parses HubSpot's marketing email dashboard export (CSV) for the Email
// page. No imports, so the tests can load it directly.
//
// The export has one row per email: name, delivered, open and click rates
// (as percentages, e.g. "24.317"), and the send date in the exporting
// user's time zone. Rows with no send date are drafts that were never sent.

export type EmailCampaign = {
  name: string
  /** Send date and time as exported, 'YYYY-MM-DDTHH:mm:ss' (the exporting user's time zone). */
  sentAt: string
  /** Send date, 'YYYY-MM-DD'. */
  sentDate: string
  delivered: number | null
  /** Percentages, e.g. 24.3 for 24.3%. */
  openRate: number | null
  clickRate: number | null
  lastUpdatedBy: string | null
}

export type EmailImport = {
  kind: 'hubspotEmails'
  uploadedAt: string
  fileName: string
  /** Sent emails only, newest first. */
  emails: EmailCampaign[]
  /** Rows without a send date (drafts), left out of `emails`. */
  draftCount: number
}

// RFC 4180-style CSV: commas, double-quoted fields, "" for a quote inside
// one, and newlines allowed inside quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const input = text.replace(/^﻿/, '')
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (inQuotes) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"'
        i++
      } else if (char === '"') {
        inQuotes = false
      } else {
        field += char
      }
    } else if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

function numberOrNull(value: string | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const n = Number(value.replace(/[,%]/g, ''))
  return Number.isFinite(n) ? n : null
}

// Columns are found by name prefix, since HubSpot appends the time zone
// ("Send Date (Your time zone)").
const REQUIRED = ['Email Name', 'Delivered', 'Open Rate', 'Click Rate', 'Send Date'] as const

export function parseHubspotEmails(text: string, fileName: string, now = new Date()): EmailImport {
  const [header, ...rows] = parseCsv(text)
  if (!header) throw new Error('This file is empty.')
  const column = (name: string) => header.findIndex((h) => h.trim().toLowerCase().startsWith(name.toLowerCase()))
  const missing = REQUIRED.filter((name) => column(name) === -1)
  if (missing.length > 0) {
    throw new Error(
      `This doesn't look like a HubSpot email dashboard export (missing ${missing.join(', ')}). Export it from Marketing → Email.`,
    )
  }
  const at = Object.fromEntries(REQUIRED.map((name) => [name, column(name)])) as Record<(typeof REQUIRED)[number], number>
  const updatedBy = column('Last updated by')

  const emails: EmailCampaign[] = []
  let draftCount = 0
  for (const row of rows) {
    const sent = (row[at['Send Date']] ?? '').trim()
    const match = sent.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/)
    if (!match) {
      draftCount += 1
      continue
    }
    emails.push({
      name: (row[at['Email Name']] ?? '').trim() || 'Untitled email',
      sentAt: `${match[1]}T${match[2].length === 5 ? `${match[2]}:00` : match[2]}`,
      sentDate: match[1],
      delivered: numberOrNull(row[at.Delivered]),
      openRate: numberOrNull(row[at['Open Rate']]),
      clickRate: numberOrNull(row[at['Click Rate']]),
      lastUpdatedBy: updatedBy >= 0 ? (row[updatedBy] ?? '').trim() || null : null,
    })
  }
  if (emails.length === 0 && draftCount === 0) throw new Error('No emails found in this file.')

  emails.sort((a, b) => (a.sentAt < b.sentAt ? 1 : a.sentAt > b.sentAt ? -1 : 0))
  return { kind: 'hubspotEmails', uploadedAt: now.toISOString(), fileName, emails, draftCount }
}
