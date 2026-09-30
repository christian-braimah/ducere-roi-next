// Sums a LinkedIn Page Analytics export's daily rows over a date range, for
// the quarter comparison. No imports, so the tests can load it directly.
//
// An export only covers the window it was downloaded for, so a range the
// export doesn't reach is "not imported" rather than zero, and a range it
// only partly covers is flagged instead of shown as complete.

export type DailyRow = { date: string; [key: string]: unknown }

export function sumDailyInRange(
  rows: DailyRow[] | undefined,
  key: string,
  range: { from: string; to: string },
): { value: number | null; note?: string } {
  const dated = (rows ?? []).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date))
  if (dated.length === 0) return { value: null, note: 'Not imported' }

  const dates = dated.map((row) => row.date).sort()
  const first = dates[0]
  const last = dates[dates.length - 1]
  if (range.to < first || range.from > last) return { value: null, note: 'Outside the imported export' }

  const value = dated
    .filter((row) => row.date >= range.from && row.date <= range.to)
    .reduce((sum, row) => sum + (Number(row[key]) || 0), 0)
  const partial = range.from < first || range.to > last
  return partial ? { value, note: `Export covers ${first} to ${last}` } : { value }
}
