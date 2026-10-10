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
import { buildMonthTrend, type MonthPoint } from './metrics'
import { defaultPeriod, NEW_PERIOD_FIELDS, periodOrDefault } from './periodDefaults'
import { monthRangeFromId, recentMonthIds, reportingToday } from '@/lib/monthRange'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

// The month it is now in Pacific time, the firm's local time.
export function currentPeriodId(): string {
  return reportingToday().slice(0, 7)
}

function periodLabel(periodId: string): string {
  const [year, month] = periodId.split('-').map(Number)
  return `${MONTH_NAMES[month - 1]} ${year}`
}

// The calendar-month date range a period id covers, as ISO dates — shared
// by every route that needs to query HubSpot for "this period's" leads
// (the main GET, and closePeriod's snapshot below).
export function periodDateRange(periodId: string): { from: string; to: string } {
  return monthRangeFromId(periodId)
}

// A period is editable when it's still open, or briefly unlocked for a
// restatement. Investment and media spend check this before writing.
// Lead outcomes do not: they stay editable after a month is closed.
export function isLocked(period: PeriodRecord): boolean {
  return period.status === 'closed' && !period.unlocked
}

// Explicit return type here (rather than letting TS infer it from the
// spread) matters: an inferred type would only pick up `id` from the
// index-signatured `PeriodRecord`, losing every other field callers need
// (investment, media spend, lock state).
function withLabel(period: PeriodRecord): PeriodRecord & { label: string; locked: boolean } {
  return { ...period, label: periodLabel(period.id), locked: isLocked(period) }
}

// The month as stored, or its default (open, nothing entered) when nothing
// has been saved for it yet. A read only: it never creates the month (it
// used to, which made every GET of the Overview's month a write, so the
// month couldn't be prefetched). See periodDefaults.ts.
export async function getPeriod(projectId: string, periodId?: string) {
  const id = periodId || currentPeriodId()
  const stored = await periodsRepo.get(projectId, id)
  return { period: withLabel(stored ?? defaultPeriod(id)), stored: stored != null }
}

// For a write: the stored month, or the default for a real month id that
// has no record yet, or null ("Period not found").
async function periodForWrite(projectId: string, periodId: string) {
  const stored = await periodsRepo.get(projectId, periodId)
  return { period: periodOrDefault(periodId, stored), stored: stored != null }
}

// The first write to a month starts its record with the fields reading it
// used to create, then applies the change (a create-only step, so a write
// racing it can't be overwritten with the defaults).
async function startIfNew(projectId: string, periodId: string, stored: boolean) {
  if (!stored) await periodsRepo.createIfMissing(projectId, periodId, { ...NEW_PERIOD_FIELDS })
}

export async function listPeriods(projectId: string) {
  const periods = await periodsRepo.list(projectId)
  return periods.map(withLabel)
}

// Partial update, blocked unless the period is editable (see isLocked).
export async function updatePeriod(projectId: string, periodId: string, data: Record<string, unknown>) {
  const { period, stored } = await periodForWrite(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (isLocked(period)) {
    throw new AppError(400, 'This period is closed. Restate it before editing.')
  }
  await startIfNew(projectId, periodId, stored)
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
  const { period, stored } = await periodForWrite(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (period.status === 'closed') throw new AppError(400, 'Period is already closed')

  await startIfNew(projectId, periodId, stored)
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
  // A month with no record is open (as reading it used to store it), so
  // this gives the same "only a closed period" answer as before.
  const { period } = await periodForWrite(projectId, periodId)
  if (!period) throw new AppError(404, 'Period not found')
  if (period.status !== 'closed') throw new AppError(400, 'Only a closed period can be restated')

  const updated = await periodsRepo.set(projectId, periodId, { unlocked: true })
  return withLabel(updated)
}

export async function saveRestatement(projectId: string, periodId: string, reason: string, restatedBy: string) {
  const { period } = await periodForWrite(projectId, periodId)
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

export type PeriodTrendPoint = MonthPoint

// One point per trailing calendar month. Investment is null for a month
// nobody has saved, so the chart can leave that month blank instead of
// drawing zero. Clients won are counted in the month the outcome was marked.
export async function getPeriodTrend(projectId: string, months = 6): Promise<PeriodTrendPoint[]> {
  const [allPeriods, outcomes] = await Promise.all([listPeriods(projectId), leadOutcomesRepo.getAll()])
  return buildMonthTrend(allPeriods, Object.values(outcomes), recentMonthIds(months))
}
