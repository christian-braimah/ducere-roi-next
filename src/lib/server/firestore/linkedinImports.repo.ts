// Firestore storage for LinkedIn Page Analytics, written both by a live
// Community Management API sync (lib/server/linkedin/sync.service.ts) and
// by the manual .xls upload (lib/server/linkedin/parseImport.ts) that
// remains the fallback. One doc per project per import kind
// (followers/content/visitors/competitors), fully replaced by `.set()` on
// every re-upload rather than merged or appended, since each export is a
// complete snapshot of "everything as of this download," not a delta.
import { getFirestore } from '../firebaseAdmin'
import type { LinkedInImport } from '../linkedin/parseImport'

const COLLECTION = 'linkedinImports'

function collection(projectId: string) {
  return getFirestore().collection('projects').doc(projectId).collection(COLLECTION)
}

export async function setImport(projectId: string, kind: string, data: LinkedInImport): Promise<void> {
  await collection(projectId).doc(kind).set(data)
}

export async function listImports(projectId: string): Promise<Record<string, LinkedInImport>> {
  const snap = await collection(projectId).get()
  const result: Record<string, LinkedInImport> = {}
  snap.docs.forEach((doc) => {
    result[doc.id] = doc.data() as LinkedInImport
  })
  return result
}
