// Firestore storage for generated AI overviews:
// projects/{projectId}/aiOverviews/{year} — one doc per calendar year,
// since the comparison is that year's four quarters — plus a single 'month'
// doc for the month tab's overview.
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

function doc(projectId: string, id: number | string) {
  return getFirestore().collection('projects').doc(projectId).collection('aiOverviews').doc(String(id))
}

export async function get(projectId: string, id: number | string): Promise<StoredAiOverview | null> {
  const snap = await doc(projectId, id).get()
  return snap.exists ? (snap.data() as StoredAiOverview) : null
}

export async function set(projectId: string, id: number | string, data: StoredAiOverview): Promise<void> {
  // Round-trip through JSON to drop `undefined` fields, which Firestore
  // rejects outright.
  await doc(projectId, id).set(JSON.parse(JSON.stringify(data)))
}
