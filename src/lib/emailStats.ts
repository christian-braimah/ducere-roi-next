// Period figures, comparisons and trend points for the Email page, from the
// uploaded HubSpot email export. Open and click rates are weighted by
// deliveries (total opens ÷ total delivered), so a 2-person test send
// doesn't count as much as a 366-person newsletter. The export runs to the
// day it was downloaded, which stands in for "today" when comparing.
import {
  bucketKey,
  bucketKeys,
  comparablePreviousRange,
  comparisonLabel,
  granularityFor,
  type Granularity,
  type MonthRange,
} from './monthRange'

export type EmailRow = {
  sentDate: string
  delivered: number | null
  openRate: number | null
  clickRate: number | null
}

export type EmailTotals = {
  sent: number
  delivered: number
  /** Percentages, weighted by deliveries; null when nothing was delivered. */
  openRate: number | null
  clickRate: number | null
}

export function emailTotals(emails: EmailRow[]): EmailTotals {
  let delivered = 0
  let opens = 0
  let clicks = 0
  let rated = 0
  for (const email of emails) {
    const d = email.delivered ?? 0
    delivered += d
    if (d > 0 && email.openRate != null && email.clickRate != null) {
      opens += (d * email.openRate) / 100
      clicks += (d * email.clickRate) / 100
      rated += d
    }
  }
  return {
    sent: emails.length,
    delivered,
    openRate: rated > 0 ? (opens / rated) * 100 : null,
    clickRate: rated > 0 ? (clicks / rated) * 100 : null,
  }
}

function between(emails: EmailRow[], from: string, to: string): EmailRow[] {
  return emails.filter((email) => email.sentDate >= from && email.sentDate <= to)
}

export type EmailPeriod = {
  current: EmailTotals
  previous: EmailTotals | null
  /** "vs Q2 2026", when there's a comparison. */
  comparedWith: string | null
}

// Totals for the range and, when the export reaches back far enough, for
// the comparable previous period. `exportedOn` is the day the export was
// downloaded; `firstSent` the oldest email in it.
export function emailPeriod(
  emails: EmailRow[],
  range: MonthRange,
  today: string,
  exportedOn: string,
  firstSent: string | null,
): EmailPeriod {
  const asOf = exportedOn < today ? exportedOn : today
  const end = range.to < asOf ? range.to : asOf
  const current = emailTotals(between(emails, range.from, end))
  const previousRange = comparablePreviousRange(range.from, range.to, asOf)
  // Before the oldest email we can't tell "none sent" from "not exported".
  const previous =
    previousRange && firstSent && previousRange.from >= firstSent.slice(0, 7) + '-01'
      ? emailTotals(between(emails, previousRange.from, previousRange.to))
      : null
  return { current, previous, comparedWith: previous ? comparisonLabel(range, asOf) : null }
}

// Per day, week or month (by the range's length): emails sent, delivered,
// and the weighted open and click rates (null where nothing was delivered).
export function emailTrend(
  emails: EmailRow[],
  range: MonthRange,
  today: string,
  exportedOn: string,
): { granularity: Granularity; points: Array<Record<string, number | string | null>> } {
  const granularity = granularityFor(range.from, range.to)
  const end = [range.to, today, exportedOn].sort()[0]
  if (range.from > end) return { granularity, points: [] }
  const byBucket = new Map<string, EmailRow[]>()
  for (const email of between(emails, range.from, end)) {
    const key = bucketKey(email.sentDate, granularity, range.from)
    byBucket.set(key, [...(byBucket.get(key) ?? []), email])
  }
  const points = bucketKeys(range.from, end, granularity).map((period) => {
    const totals = emailTotals(byBucket.get(period) ?? [])
    return { period, sent: totals.sent, delivered: totals.delivered, openRate: totals.openRate, clickRate: totals.clickRate }
  })
  return { granularity, points }
}
