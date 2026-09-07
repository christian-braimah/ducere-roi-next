// Single shared Firebase Admin SDK instance for the whole API — every other
// server module that needs Firestore or Firebase Auth imports `getAuth`/
// `getFirestore` from here rather than initializing its own app.
//
// On GCP compute (Cloud Run) the Admin SDK falls back to Application
// Default Credentials automatically. Vercel has no ADC, so when
// FIREBASE_SERVICE_ACCOUNT_KEY is set (see googleCredentials.ts) we pass an
// explicit service-account credential instead.
import { getApps, initializeApp, cert, type App, type ServiceAccount } from 'firebase-admin/app'
import { getAuth as getFirebaseAuth } from 'firebase-admin/auth'
import { getFirestore as getFirebaseFirestore } from 'firebase-admin/firestore'
import { getEnv } from './env'
import { getServiceAccountCredentials } from './googleCredentials'

function getFirebaseApp(): App {
  const [app] = getApps()
  if (app) return app

  const credentials = getServiceAccountCredentials()
  return initializeApp({
    projectId: getEnv().firebaseProjectId,
    // cert()'s TS type only declares the camelCase {projectId, clientEmail,
    // privateKey} shape, but it accepts the raw downloaded JSON's
    // snake_case fields too (it normalizes internally) — which is the same
    // shape GA4's `credentials` option needs, so googleCredentials.ts keeps
    // it as-is rather than converting twice.
    ...(credentials ? { credential: cert(credentials as unknown as ServiceAccount) } : {}),
  })
}

export function getAuth() {
  return getFirebaseAuth(getFirebaseApp())
}

export function getFirestore() {
  return getFirebaseFirestore(getFirebaseApp())
}
