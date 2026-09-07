// Shared service-account credential resolution for every Google client in
// this app (Firebase Admin, GA4 Data API).
//
// On GCP compute (Cloud Run) these clients fall back to Application Default
// Credentials automatically — no key file needed. Vercel has no equivalent,
// so FIREBASE_SERVICE_ACCOUNT_KEY carries an explicit base64-encoded
// service-account JSON key instead. One service account covers both
// Firestore/Auth admin access and GA4 Data API access (it must also be
// granted Viewer on each GA4 property in Google Analytics Admin).
export type ServiceAccountCredentials = {
  client_email: string
  private_key: string
  [key: string]: unknown
}

let cached: ServiceAccountCredentials | null | undefined

export function getServiceAccountCredentials(): ServiceAccountCredentials | undefined {
  if (cached === undefined) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
    cached = raw ? (JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as ServiceAccountCredentials) : null
  }
  return cached ?? undefined
}
