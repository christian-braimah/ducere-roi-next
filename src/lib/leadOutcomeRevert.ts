// Undo for a lead's status: puts back the status, reason and "last updated"
// stamp the lead had before, rather than saving the old status as a new
// change. Saving it anew would stamp outcomeUpdatedAt with now, so a stale
// lead that was marked and then un-marked would drop off the close
// checklist and Alerts as if someone had confirmed it.
//
// No imports, so it's shared by the dialog, the API route and the tests.

/** What a lead's status looked like before a change, as the API needs it back. */
export type OutcomeSnapshot = {
  outcome: string
  reason: string | null
  outcomeUpdatedAt: string | null
  outcomeUpdatedBy: string | null
}

export function snapshotOf(lead: {
  outcome: string
  outcomeReason: string | null
  outcomeUpdatedAt: string | null
  outcomeUpdatedBy: string | null
}): OutcomeSnapshot {
  return {
    outcome: lead.outcome,
    reason: lead.outcomeReason,
    outcomeUpdatedAt: lead.outcomeUpdatedAt,
    outcomeUpdatedBy: lead.outcomeUpdatedBy,
  }
}

/**
 * Why a "last updated" stamp can't be restored, or null if it can. A revert
 * only ever puts back an earlier state: null (never updated) or a real
 * timestamp that isn't in the future, so it can't be used to make a lead
 * look freshly confirmed.
 */
export function revertTimestampProblem(value: string | null, now: Date = new Date()): string | null {
  if (value === null) return null
  const at = Date.parse(value)
  if (Number.isNaN(at)) return 'The previous update time is not a valid date'
  if (at > now.getTime()) return 'The previous update time is in the future'
  return null
}
