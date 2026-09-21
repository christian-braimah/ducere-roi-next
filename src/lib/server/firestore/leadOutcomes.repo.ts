// Firestore CRUD for portal-owned lead outcomes — doc id is the HubSpot
// contact id. Deliberately holds only the outcome + who/when marked it,
// never the lead's name/email/etc (that stays live in HubSpot and is
// merged in at read time by hubspot.service.ts's getQualifiedLeads). Not
// nested under a period: outcomes stay editable indefinitely, decoupled
// from a period's frozen snapshot (a May lead can become a client in
// November without restating May).
import { getFirestore } from '../firebaseAdmin'

const COLLECTION = 'leadOutcomes'

export type OutcomeRecord = {
  id: string
  outcome: string
  outcomeUpdatedBy: string | null
  outcomeUpdatedAt: string | null
}

export const DEFAULT_OUTCOME = 'Not yet marked'

function collection() {
  return getFirestore().collection(COLLECTION)
}

// Returns every stored outcome, keyed by HubSpot contact id, for the
// caller to merge onto a page of live HubSpot contacts.
export async function getAll(): Promise<Record<string, OutcomeRecord>> {
  const snap = await collection().get()
  const result: Record<string, OutcomeRecord> = {}
  snap.docs.forEach((doc) => {
    result[doc.id] = { id: doc.id, ...doc.data() } as OutcomeRecord
  })
  return result
}

export async function setOutcome(hubspotContactId: string, outcome: string, updatedBy: string): Promise<OutcomeRecord> {
  const ref = collection().doc(hubspotContactId)
  await ref.set(
    { outcome, outcomeUpdatedBy: updatedBy, outcomeUpdatedAt: new Date().toISOString() },
    { merge: true },
  )
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() } as OutcomeRecord
}
