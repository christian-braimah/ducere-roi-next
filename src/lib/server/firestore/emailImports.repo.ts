// Firestore storage for the uploaded HubSpot email dashboard export (see
// lib/server/email/parseHubspotEmails.ts). One doc per project, replaced on
// every upload: each export is a complete snapshot of every email.
import { getFirestore } from '../firebaseAdmin'
import type { EmailImport } from '../email/parseHubspotEmails'

const COLLECTION = 'emailImports'
const DOC = 'hubspot'

function doc(projectId: string) {
  return getFirestore().collection('projects').doc(projectId).collection(COLLECTION).doc(DOC)
}

export async function setImport(projectId: string, data: EmailImport): Promise<void> {
  await doc(projectId).set(data)
}

export async function getImport(projectId: string): Promise<EmailImport | null> {
  const snap = await doc(projectId).get()
  return snap.exists ? (snap.data() as EmailImport) : null
}
