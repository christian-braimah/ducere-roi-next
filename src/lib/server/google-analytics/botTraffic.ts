// Flags GA4 city rows that are probably crawlers rather than people. GA4
// already drops traffic from the IAB's known-bot list, but headless
// crawlers and scrapers running in cloud data centres get through and show
// up as "users" in the towns those data centres are in. Two signals:
//
// 1. The city is a known cloud data-centre hub (AWS us-east-1 in Ashburn,
//    Google in Council Bluffs and The Dalles, and so on). Real people live
//    there too, but in tiny numbers next to the server traffic.
// 2. Sessions with almost no engagement: a real visitor scrolls or clicks;
//    a crawler loads the page and leaves.
//
// It's a heuristic, so the UI says "likely" and the figures stay in the
// totals; nothing is removed from GA4's numbers.

// city|region, lowercase. Region is included where the city name is common
// elsewhere (Quincy, WA is Microsoft and Yahoo; Quincy, MA is not).
const DATA_CENTRE_CITIES = new Set([
  'ashburn|virginia',
  'sterling|virginia',
  'boardman|oregon',
  'the dalles|oregon',
  'prineville|oregon',
  'council bluffs|iowa',
  'quincy|washington',
  'moses lake|washington',
  'lenoir|north carolina',
  'forest city|north carolina',
  'lanzhou|gansu',
])

// Below this engagement rate, with enough sessions to judge, the traffic
// behaves like a crawler. A normal page sits well above 40%.
const LOW_ENGAGEMENT_RATE = 0.05
const MIN_SESSIONS_TO_JUDGE = 20

export type BotReason = 'dataCentre' | 'noEngagement'

export function botReason(row: {
  city: string
  region: string
  sessions: number
  engagementRate: number
}): BotReason | null {
  if (DATA_CENTRE_CITIES.has(`${row.city.toLowerCase()}|${row.region.toLowerCase()}`)) return 'dataCentre'
  if (row.sessions >= MIN_SESSIONS_TO_JUDGE && row.engagementRate < LOW_ENGAGEMENT_RATE) return 'noEngagement'
  return null
}
