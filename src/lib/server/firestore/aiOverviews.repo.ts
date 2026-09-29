// Firestore storage for generated AI overviews:
// projects/{projectId}/aiOverviews/{role}-{year}. One doc per role because
// the facts are role-shaped (the CEO's investment/return figures never go
// into the staff overview), and per year because the comparison is the
// calendar year's four quarters.
import type { AiOverview } from '@/lib/aiOverview/types'
import type { RawQuarterCache } from '../aiOverview/facts'
import { getFirestore } from '../firebaseAdmin'

export type StoredAiOverview = {
  overview: AiOverview
  rawCache: RawQuarterCache
  /** Hash of every period doc + lead outcome the overview was built from. */
  inputsKey: string
  /** UTC date it was generated — live sources are refreshed once a day. */
  dayKey: string
}

function doc(projectId: string, role: string, year: number) {
  return getFirestore().collection('projects').doc(projectId).collection('aiOverviews').doc(`${role}-${year}`)
}

export async function get(projectId: string, role: string, year: number): Promise<StoredAiOverview | null> {
  const snap = await doc(projectId, role, year).get()
  return snap.exists ? (snap.data() as StoredAiOverview) : null
}

export async function set(projectId: string, role: string, year: number, data: StoredAiOverview): Promise<void> {
  // Round-trip through JSON to drop `undefined` fields, which Firestore
  // rejects outright.
  await doc(projectId, role, year).set(JSON.parse(JSON.stringify(data)))
}
