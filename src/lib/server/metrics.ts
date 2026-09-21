// Pure ROI/return calculations for the Overview page — no React, no
// Firestore, easy to unit test in isolation. Mirrors the HANDOFF.md
// prototype's renderReturn()/renderInvest() math exactly.

export type Assumptions = {
  avgHouseholdAum: number
  feePct: number
  tenureYears: number
  priorClients: number
}

export type ReturnResult = {
  invested: number
  households: number
  revenueYear1: number
  revenueOverTenure: number
  returnMultipleYear1: number | null
  returnMultipleTenure: number | null
  costPerHousehold: number | null
  paybackMonths: number | null
}

// `newClients` is the count of leads marked "Became client" to date (see
// leadOutcomes.repo.ts) — deliberately not period-scoped, since outcomes
// stay editable indefinitely and roll into one running figure.
export function computeReturn(invested: number, newClients: number, assumptions: Assumptions): ReturnResult {
  const households = newClients + assumptions.priorClients
  const annualRevenuePerHousehold = assumptions.avgHouseholdAum * (assumptions.feePct / 100)
  const revenueYear1 = households * annualRevenuePerHousehold
  const revenueOverTenure = revenueYear1 * assumptions.tenureYears

  const hasReturn = newClients > 0 && invested > 0
  return {
    invested,
    households,
    revenueYear1,
    revenueOverTenure,
    returnMultipleYear1: hasReturn ? revenueYear1 / invested : null,
    returnMultipleTenure: hasReturn ? revenueOverTenure / invested : null,
    costPerHousehold: newClients > 0 ? invested / newClients : null,
    paybackMonths: hasReturn ? Math.ceil(invested / (revenueYear1 / 12)) : null,
  }
}

// Media-drift gap: positive means media is running above the implied
// budget (investment minus the agreed agency fee), negative means below.
// Returns null when the gap is under the flag threshold — HANDOFF.md's own
// $250 line.
const MEDIA_DRIFT_THRESHOLD = 250

export function mediaDriftGap(investment: number, agreedFee: number, actualMediaSpend: number): number | null {
  const expected = investment - agreedFee
  const gap = actualMediaSpend - expected
  return Math.abs(gap) >= MEDIA_DRIFT_THRESHOLD ? gap : null
}
