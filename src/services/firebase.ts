import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app'
import {
  browserLocalPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth'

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

// initializeAuth rather than getAuth: getAuth also wires up the popup/redirect
// sign-in resolver, which on Safari, iOS and mobile browsers loads
// apis.google.com's script and an iframe from the auth domain at startup.
// Sign-in here is email/password only, so neither is needed (and the CSP in
// next.config.ts doesn't allow them). Adding Google/popup sign-in later means
// passing `popupRedirectResolver: browserPopupRedirectResolver` here and
// allowing those origins in the CSP.
function createAuth(app: FirebaseApp): Auth {
  try {
    return initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
  } catch (err) {
    // Already initialized for this app (a hot reload re-running this module).
    if ((err as { code?: string }).code === 'auth/already-initialized') return getAuth(app)
    throw err
  }
}

export const auth = createAuth(firebaseApp)
