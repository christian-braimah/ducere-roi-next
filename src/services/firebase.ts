import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app'
import { getAuth } from 'firebase/auth'

const configuredFirebaseConfig: FirebaseOptions = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}

const fallbackFirebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyA00000000000000000000000000000000',
  authDomain: 'localhost',
  projectId: 'unconfigured',
  appId: '1:000000000000:web:0000000000000000000000',
}

const hasFirebaseConfig = Boolean(
  configuredFirebaseConfig.apiKey &&
    configuredFirebaseConfig.authDomain &&
    configuredFirebaseConfig.projectId &&
    configuredFirebaseConfig.appId,
)

const firebaseConfig = hasFirebaseConfig ? configuredFirebaseConfig : fallbackFirebaseConfig
const firebaseApp = getApps()[0] ?? initializeApp(firebaseConfig)

export const auth = getAuth(firebaseApp)
