// The team's context notes for the AI overview, per quarter:
// projects/{projectId}/overviewNotes/{year} → { notes: { '2026-Q3': '…' } }.
// Facts from the firm's side that the figures can't show (a paused
// campaign, new website pages), which the AI may use to explain changes.
import { getFirestore } from '../firebaseAdmin'

export type OverviewNotes = { notes: Record<string, string>; updatedAt?: string }

function doc(projectId: string, year: number) {
  return getFirestore().collection('projects').doc(projectId).collection('overviewNotes').doc(String(year))
}

export async function get(projectId: string, year: number): Promise<Record<string, string>> {
  const snap = await doc(projectId, year).get()
  return snap.exists ? ((snap.data() as OverviewNotes).notes ?? {}) : {}
}

export async function setQuarter(projectId: string, year: number, quarterKey: string, text: string): Promise<void> {
  await doc(projectId, year).set({ notes: { [quarterKey]: text }, updatedAt: new Date().toISOString() }, { merge: true })
}
