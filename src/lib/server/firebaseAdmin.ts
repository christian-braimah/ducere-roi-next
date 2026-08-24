// Single shared Firebase Admin SDK instance for the whole API — every other
// server module that needs Firestore or Firebase Auth imports `getAuth`/
// `getFirestore` from here rather than initializing its own app.
//
// No explicit credentials are passed to initializeApp: the Admin SDK falls
// back to Application Default Credentials (a service account attached to
// the Cloud Run/GCP environment in production, or `gcloud auth
// application-default login` / GOOGLE_APPLICATION_CREDENTIALS locally),
// which is why no key file appears anywhere in this codebase.
import { getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth as getFirebaseAuth } from 'firebase-admin/auth'
import { getFirestore as getFirebaseFirestore } from 'firebase-admin/firestore'
import { getEnv } from './env'

function getFirebaseApp(): App {
  const [app] = getApps()
  if (app) return app

  return initializeApp({
    projectId: getEnv().firebaseProjectId,
  })
}

export function getAuth() {
  return getFirebaseAuth(getFirebaseApp())
}

export function getFirestore() {
  return getFirebaseFirestore(getFirebaseApp())
}
