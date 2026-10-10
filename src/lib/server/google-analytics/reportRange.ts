// The ISO dates a GA4 website report covers: the caller's dates (already
// ISO), else the last 28 days up to today (UTC). Worked out once, before any
// report runs, so every report for a page can start at the same time on the
// same range (see the metrics route) and the response can label it.
export function resolveReportRange(
  { startDate, endDate }: { startDate?: string; endDate?: string } = {},
  now: Date = new Date(),
): { from: string; to: string } {
  const twentyEightDaysAgo = new Date(now)
  twentyEightDaysAgo.setUTCDate(twentyEightDaysAgo.getUTCDate() - 28)
  return {
    from: startDate || twentyEightDaysAgo.toISOString().slice(0, 10),
    to: endDate || now.toISOString().slice(0, 10),
  }
}
