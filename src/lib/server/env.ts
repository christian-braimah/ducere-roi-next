// Server-only environment configuration. Next.js loads `.env*` files
// automatically (no dotenv needed). Validation is deferred to first access
// (rather than thrown at module-import time) so `next build`'s static
// analysis of route modules never fails just because a deploy-time secret
// isn't set in the build environment.
let cached: Env | null = null

type Env = {
  nodeEnv: string
  frontendUrl: string
  firebaseProjectId: string
  tokenEncryptionKey: string
  hubspotServiceKey: string
  linkedin: {
    clientId: string
    clientSecret: string
    redirectUri: string
    oauthStateSecret: string
  }
}

// Load-bearing for the whole API (Firebase project ID for Admin SDK init,
// encryption key for reading/writing anything in the serverSecrets
// Firestore collection — see crypto.ts) — fail fast with a clear error the
// first time any server code actually needs them, rather than letting a
// request fail confusingly deep inside a Firestore call.
const required = ['FIREBASE_PROJECT_ID', 'TOKEN_ENCRYPTION_KEY'] as const

export function getEnv(): Env {
  if (cached) return cached

  for (const key of required) {
    if (!process.env[key]) {
      throw new AppErrorFallback(`Missing required environment variable: ${key}`)
    }
  }

  cached = Object.freeze({
    nodeEnv: process.env.NODE_ENV || 'development',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID as string,
    tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY as string,
    // Single account-wide HubSpot Service Key (or Private App access
    // token) — this app only ever talks to one HubSpot account, so there's
    // no per-user credential to collect through the UI. Not in `required`
    // above: the rest of the app should still boot without it, and
    // hubspot/client.ts throws a clear error the moment something actually
    // tries to call HubSpot without it configured.
    hubspotServiceKey: process.env.HUBSPOT_SERVICE_KEY || '',
    linkedin: {
      clientId: process.env.LINKEDIN_CLIENT_ID || '',
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET || '',
      redirectUri: process.env.LINKEDIN_REDIRECT_URI || '',
      oauthStateSecret: process.env.LINKEDIN_OAUTH_STATE_SECRET || '',
    },
  })

  return cached
}

// Plain Error, not the real AppError (importing it here would create a
// circular import between env.ts and any module that both configures env
// and wants to throw AppErrors). A missing required env var is a server
// misconfiguration, not a request-shaped error anyway — surfacing as a 500
// via the default error path in `withApi` is correct.
class AppErrorFallback extends Error {}
