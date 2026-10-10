// Firestore CRUD for portal-owned lead outcomes — doc id is the HubSpot
// contact id. Deliberately holds only the outcome + who/when marked it,
// never the lead's name/email/etc (that stays live in HubSpot and is
// merged in at read time by hubspot.service.ts's getLeads). Not
// nested under a period: outcomes stay editable indefinitely, decoupled
// from a period's frozen snapshot (a May lead can become a client in
// November without restating May).
import { getFirestore } from '../firebaseAdmin'

const COLLECTION = 'leadOutcomes'

// What an advisor recorded about a lead added by hand on the Leads page —
// the parts HubSpot has no contact property for yet. Name, email, phone and
// advisor live on the HubSpot contact itself.
export type LeadDetails = {
  source: string
  referredBy: string | null
  investableAssets: string | null
  /** YYYY-MM-DD: the month the lead counts in, rather than when it was entered. */
  firstContactDate: string
  notes: string | null
  addedBy: string
  addedAt: string
}

export type OutcomeRecord = {
  id: string
  outcome: string
  outcomeUpdatedBy: string | null
  outcomeUpdatedAt: string | null
  /** Why, for statuses that need one (Not qualified, Not a lead). */
  outcomeReason?: string | null
  details?: LeadDetails
}

export const DEFAULT_OUTCOME = 'Not yet marked'

function collection() {
  return getFirestore().collection(COLLECTION)
}

// Returns every stored outcome, keyed by HubSpot contact id, for the
// caller to merge onto a page of live HubSpot contacts.
// Every part of a page load (leads, earlier leads, the funnel) reads all
// outcomes at once; reads already in flight are shared, so they make one
// Firestore read. A finished read isn't kept: a status just saved always
// shows on the next read.
let inFlight: Promise<Record<string, OutcomeRecord>> | null = null

export function getAll(): Promise<Record<string, OutcomeRecord>> {
  if (!inFlight) inFlight = readAll().finally(() => (inFlight = null))
  return inFlight
}

async function readAll(): Promise<Record<string, OutcomeRecord>> {
  const snap = await collection().get()
  const result: Record<string, OutcomeRecord> = {}
  snap.docs.forEach((doc) => {
    result[doc.id] = { id: doc.id, ...doc.data() } as OutcomeRecord
  })
  return result
}

export async function setOutcome(
  hubspotContactId: string,
  outcome: string,
  updatedBy: string,
  reason: string | null = null,
): Promise<OutcomeRecord> {
  const ref = collection().doc(hubspotContactId)
  await ref.set(
    { outcome, outcomeReason: reason, outcomeUpdatedBy: updatedBy, outcomeUpdatedAt: new Date().toISOString() },
    { merge: true },
  )
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() } as OutcomeRecord
}

// Undoes a status change: writes back the status, reason and "last updated"
// who/when the lead had before (see lib/leadOutcomeRevert.ts), instead of
// stamping now. Who undid it, and when, is kept alongside for the record.
export async function revertOutcome(
  hubspotContactId: string,
  previous: { outcome: string; reason: string | null; outcomeUpdatedAt: string | null; outcomeUpdatedBy: string | null },
  revertedBy: string,
): Promise<OutcomeRecord> {
  const ref = collection().doc(hubspotContactId)
  await ref.set(
    {
      outcome: previous.outcome,
      outcomeReason: previous.reason,
      outcomeUpdatedBy: previous.outcomeUpdatedBy,
      outcomeUpdatedAt: previous.outcomeUpdatedAt,
      outcomeRevertedBy: revertedBy,
      outcomeRevertedAt: new Date().toISOString(),
    },
    { merge: true },
  )
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() } as OutcomeRecord
}

// Records a hand-added lead's details and starting outcome, keyed by the
// HubSpot contact id it was created as.
export async function setLeadDetails(
  hubspotContactId: string,
  details: LeadDetails,
  outcome: string,
): Promise<void> {
  await collection()
    .doc(hubspotContactId)
    .set(
      { details, outcome, outcomeUpdatedBy: details.addedBy, outcomeUpdatedAt: details.addedAt },
      { merge: true },
    )
}
