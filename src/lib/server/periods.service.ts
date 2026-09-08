// Period lifecycle: open -> closed -> (optionally) briefly unlocked to
// restate -> closed again. Mirrors the handoff prototype's own state
// machine exactly: `status` only ever moves open -> closed once; a closed
// period is temporarily `unlocked` for editing, and saving a restatement
// (which requires a reason) turns `unlocked` back off and sets `restated`.
// `status` itself never reverts to 'open' once closed.
import { AppError } from './AppError'
import * as periodsRepo from './firestore/periods.repo'
import type { PeriodRecord } from './firestore/periods.repo'
import * as leadOutcomesRepo from './firestore/leadOutcomes.repo'
import type { Assumptions } from './metrics'

const DEFAULT_ASSUMPTIONS: Assumptions = { avgHouseholdAum: 2500000, feePct: 1.0, tenureYears: 10, priorClients: 0 }

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export function currentPeriodId(): string {
  const now = new Date()
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

function periodLabel(periodId: string): string {
  const [year, month] = periodId.split('-').map(Number)
  return `${MONTH_NAMES[month - 1]} ${year}`
}

// The calendar-month date range a period id covers, as ISO dates — shared
// by every route that needs to query HubSpot for "this period's" leads
// (the main GET, and closePeriod's snapshot below).
export function periodDateRange(periodId: string): { from: string; to: string } {
  const [year, month] = periodId.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { from: `${periodId}-01`, to: `${periodId}-${String(lastDay).padStart(2, '0')}` }
}

// A period is editable when it's still open, or briefly unlocked for a
// restatement — everything else (investment, assumptions, commentary,
// LinkedIn ingest) checks this before writing.
export function isLocked(period: PeriodRecord): boolean {
  return period.status === 'closed' && !period.unlocked
}

// Explicit return type here (rather than letting TS infer it from the
// spread) matters: an inferred type would only pick up `id` from the
// index-signatured `PeriodRecord`, losing every other field callers need
// (investment, assumptions, commentary, etc).
function withLabel(period: PeriodRecord): PeriodRecord & { label: string; locked: boolean } {
  return { ...period, label: periodLabel(period.id), locked: isLocked(period) }
}

export async function getOrCreatePeriod(projectId: string, periodId?: string) {
  const id = periodId || currentPeriodId()
  let period = await periodsRepo.get(projectId, id)
  if (!period) {
    period = await periodsRepo.set(projectId, id, {
      status: 'open',
      investment: 0,
      agreedFee: 0,
      mediaSpend: { googleAds: 0, linkedin: 0 },
      assumptions: DEFAULT_ASSUMPTIONS,
      commentary: { changed: '', next: '', need: '' },
      reach: { rickLinkedInReach: 0, zaneLinkedInReach: 0, articlesPublished: 0 },
    })
  }
  return withLabel(period)
}

export async function listPeriods(projectId: string) {
  const periods = await periodsRepo.list(projectId)
  return periods.map(withLabel)
}

// Partial update, blocked unless the period is editable (see isLocked).
export async function updatePeriod(projectId: string, periodId: string, data: Record<string, unknown>) {
  const period = await periodsRepo.get(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (isLocked(period)) {
    throw new AppError(400, 'This period is closed. Restate it before editing.')
  }
  const updated = await periodsRepo.set(projectId, periodId, data)
  return withLabel(updated)
}

// Freezes a period: records the qualified-lead/rejected-inquiry counts at
// this moment (per the product decision that spend/lead counts freeze at
// close, while outcomes stay editable indefinitely via leadOutcomes.repo.ts
// — decoupled from any period).
export async function closePeriod(
  projectId: string,
  periodId: string,
  { qualifiedLeadCount, rejectedInquiries }: { qualifiedLeadCount: number; rejectedInquiries: number },
) {
  const period = await periodsRepo.get(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (period.status === 'closed') throw new AppError(400, 'Period is already closed')

  const updated = await periodsRepo.set(projectId, periodId, {
    status: 'closed',
    closedAt: new Date().toISOString(),
    qualifiedLeadCount,
    rejectedInquiries,
  })
  return withLabel(updated)
}

// Temporarily reopens a closed period for editing, without a reason yet —
// the reason is required at saveRestatement() below, matching the
// prototype's two-step "unlock, then save with a reason" flow.
export async function unlockForRestate(projectId: string, periodId: string) {
  const period = await periodsRepo.get(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (period.status !== 'closed') throw new AppError(400, 'Only a closed period can be restated')

  const updated = await periodsRepo.set(projectId, periodId, { unlocked: true })
  return withLabel(updated)
}

export async function saveRestatement(projectId: string, periodId: string, reason: string, restatedBy: string) {
  const period = await periodsRepo.get(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (!period.unlocked) throw new AppError(400, 'Period is not unlocked for restatement')
  if (!reason.trim()) throw new AppError(400, 'A reason is required to restate a period')

  const updated = await periodsRepo.set(projectId, periodId, {
    unlocked: false,
    restated: true,
    restateReason: reason.trim(),
    restatedAt: new Date().toISOString(),
    restatedBy,
  })
  return withLabel(updated)
}

export type PeriodTrendPoint = { month: string; investment: number; revenueYear1: number }

// Cumulative Investment-to-date vs. modelled Revenue-to-date, one point per
// trailing calendar month — the Overview page's "is the return line
// catching up to the investment line" chart. Doesn't require a period doc
// to exist for every month: missing months just contribute zero investment
// (same "fill the gaps" treatment as the Website growth chart), and
// investment from before the displayed window is folded into the first
// point's baseline so early months aren't shown as an artificial reset to
// zero.
//
// Revenue-to-date at month M is derived from how many leads were marked
// "Became client" ON OR BEFORE the end of month M (leadOutcomes.repo.ts's
// outcomeUpdatedAt) — an approximation, since a retroactively-corrected
// outcome shifts the timeline slightly, but it's the best signal available
// given outcomes are deliberately decoupled from any period (see 10.1).
// Uses the most recent period's assumptions throughout, same convention the
// main GET /overview route already uses for the current cumulative return.
export async function getPeriodTrend(projectId: string, months = 6): Promise<PeriodTrendPoint[]> {
  const allPeriods = await listPeriods(projectId)

  const today = new Date()
  const monthIds: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1))
    monthIds.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }

  const windowStart = monthIds[0]
  const baselineInvestment = allPeriods
    .filter((p) => p.id < windowStart)
    .reduce((sum, p) => sum + (Number(p.investment) || 0), 0)
  const investmentByMonth = new Map(allPeriods.map((p) => [p.id, Number(p.investment) || 0]))

  const assumptions = (allPeriods[0]?.assumptions as Assumptions | undefined) || DEFAULT_ASSUMPTIONS
  const annualRevenuePerHousehold = assumptions.avgHouseholdAum * (assumptions.feePct / 100)

  const outcomes = await leadOutcomesRepo.getAll()
  const becameClientDates = Object.values(outcomes)
    .filter((o) => o.outcome === 'Became client' && o.outcomeUpdatedAt)
    .map((o) => o.outcomeUpdatedAt as string)
    .sort()

  let cumulativeInvestment = baselineInvestment
  return monthIds.map((month) => {
    cumulativeInvestment += investmentByMonth.get(month) || 0
    const endOfMonth = `${periodDateRange(month).to}T23:59:59.999Z`
    const clientsToDate = becameClientDates.filter((d) => d <= endOfMonth).length + assumptions.priorClients
    return {
      month,
      investment: cumulativeInvestment,
      revenueYear1: clientsToDate * annualRevenuePerHousehold,
    }
  })
}
