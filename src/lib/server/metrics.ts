// Figures the Overview page is allowed to show. A stored 0 is a real entry
// only after someone has saved the field. Opening a month used to write 0
// automatically, and that must not read as "this cost nothing."

export function amountEntered(amount: unknown, setFlag: unknown): boolean {
  return setFlag === true || Number(amount) > 0
}

export function costPer(cost: number | null, count: number): number | null {
  if (cost == null || count <= 0) return null
  return cost / count
}

export type ResolvedMedia = {
  amount: number | null
  googleAds: number | null
  linkedin: number | null
  googleSource: 'bigquery' | 'manual' | 'missing'
  note: string | null
}

// Google Ads from BigQuery wins over a typed figure. LinkedIn is typed
// until an API exists. The total is missing only when neither side has
// been recorded. A missing side is called out rather than added in as zero.
export function resolveMediaSpend(input: {
  bigQueryGoogleAds: number | null
  manualGoogleAds: unknown
  manualGoogleAdsSet: unknown
  linkedin: unknown
  linkedinSet: unknown
}): ResolvedMedia {
  const googleManualEntered = amountEntered(input.manualGoogleAds, input.manualGoogleAdsSet)
  const linkedinEntered = amountEntered(input.linkedin, input.linkedinSet)

  let googleAds: number | null = null
  let googleSource: ResolvedMedia['googleSource'] = 'missing'
  if (input.bigQueryGoogleAds != null) {
    googleAds = input.bigQueryGoogleAds
    googleSource = 'bigquery'
  } else if (googleManualEntered) {
    googleAds = Number(input.manualGoogleAds) || 0
    googleSource = 'manual'
  }

  const linkedin = linkedinEntered ? Number(input.linkedin) || 0 : null
  if (googleAds == null && linkedin == null) {
    return { amount: null, googleAds: null, linkedin: null, googleSource, note: 'Not entered' }
  }

  const notes: string[] = []
  if (googleAds == null) notes.push('Google Ads spend not entered')
  if (linkedin == null) notes.push('LinkedIn Ads spend not entered')
  return {
    amount: (googleAds ?? 0) + (linkedin ?? 0),
    googleAds,
    linkedin,
    googleSource,
    note: notes.length > 0 ? notes.join('. ') : null,
  }
}

export type PeriodMoney = {
  id: string
  investment?: unknown
  investmentSet?: unknown
}

export type ClientMark = {
  outcome: string
  outcomeUpdatedAt: string | null
}

export type MonthPoint = {
  month: string
  investment: number | null
  clientsWon: number
}

export function investmentValue(period: PeriodMoney | undefined): number | null {
  if (!period || !amountEntered(period.investment, period.investmentSet)) return null
  return Number(period.investment) || 0
}

export function buildMonthTrend(periods: PeriodMoney[], marks: ClientMark[], monthIds: string[]): MonthPoint[] {
  const byId = new Map(periods.map((period) => [period.id, period]))
  const clients = new Map<string, number>()
  for (const mark of marks) {
    if (mark.outcome !== 'Became client' || !mark.outcomeUpdatedAt) continue
    const month = mark.outcomeUpdatedAt.slice(0, 7)
    clients.set(month, (clients.get(month) || 0) + 1)
  }
  return monthIds.map((month) => ({
    month,
    investment: investmentValue(byId.get(month)),
    clientsWon: clients.get(month) || 0,
  }))
}

export type ToDateFigures = {
  clientsWon: number
  investment: number | null
  costPerClient: number | null
  monthsEntered: number
  monthsMissing: number
}

export function toDateFigures(periods: PeriodMoney[], clientsWon: number): ToDateFigures {
  const entered = periods.filter((period) => amountEntered(period.investment, period.investmentSet))
  const investment = entered.length > 0 ? entered.reduce((sum, period) => sum + (Number(period.investment) || 0), 0) : null
  return {
    clientsWon,
    investment,
    costPerClient: costPer(investment, clientsWon),
    monthsEntered: entered.length,
    monthsMissing: periods.length - entered.length,
  }
}
