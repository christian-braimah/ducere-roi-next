// Firestore CRUD helpers for projects/{projectId}/sourceMappings/{mappingId}
//
// Document shape: { provider: 'hubspot' | 'linkedin', externalId: string,
// externalType: string }. These docs are what let sync logic figure out
// which project a given HubSpot deal or LinkedIn campaign belongs to —
// without a mapping, a synced record has no project to attribute its
// cost/return to.
import { getFirestore } from '../firebaseAdmin'

export type SourceMappingRecord = { id: string; [key: string]: unknown }

function collection(projectId: string) {
  return getFirestore().collection('projects').doc(projectId).collection('sourceMappings')
}

export async function listSourceMappings(projectId: string): Promise<SourceMappingRecord[]> {
  const snap = await collection(projectId).get()
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as SourceMappingRecord)
}

export async function createSourceMapping(
  projectId: string,
  data: Record<string, unknown>,
): Promise<SourceMappingRecord> {
  const ref = await collection(projectId).add(data)
  const snap = await ref.get()
  return { id: snap.id, ...snap.data() }
}

export async function deleteSourceMapping(projectId: string, mappingId: string): Promise<void> {
  await collection(projectId).doc(mappingId).delete()
}

export async function getSourceMapping(
  projectId: string,
  mappingId: string,
): Promise<SourceMappingRecord | null> {
  const snap = await collection(projectId).doc(mappingId).get()
  if (!snap.exists) return null
  return { id: snap.id, ...snap.data() }
}
