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
  hubspotServiceKey: string
  googleAdsBigQueryDatasetId: string
  googleAdsBigQueryProjectId: string
  ceoEmails: string[]
  geminiApiKey: string
  geminiModel: string
  zoomAccountId: string
  zoomClientId: string
  zoomClientSecret: string
  webflowApiToken: string
  defaultProjectId: string
  ga4PropertyId: string
}

// Load-bearing for the whole API (Firebase project ID for Admin SDK init) —
// fail fast with a clear error the first time any server code actually
// needs it, rather than letting a request fail confusingly deep inside a
// Firestore call.
const required = ['FIREBASE_PROJECT_ID'] as const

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
    // Single account-wide HubSpot Service Key (or Private App access
    // token) — this app only ever talks to one HubSpot account, so there's
    // no per-user credential to collect through the UI. Not in `required`
    // above: the rest of the app should still boot without it, and
    // hubspot/client.ts throws a clear error the moment something actually
    // tries to call HubSpot without it configured.
    hubspotServiceKey: process.env.HUBSPOT_SERVICE_KEY || '',
    // Single account-wide BigQuery dataset ID (the output of BigQuery Data
    // Transfer Service for Google Ads, set up once outside this app) — same
    // "one org, one account-wide credential" model as hubspotServiceKey
    // above, not a per-user value collected through the UI. Not in
    // `required`: the rest of the app boots fine without it, and
    // google-ads/googleAds.service.ts's isConfigured() is what every caller
    // checks before using it.
    googleAdsBigQueryDatasetId: process.env.GOOGLE_ADS_BIGQUERY_DATASET_ID || '',
    // The GCP project the Ads BigQuery dataset actually lives in — NOT
    // necessarily this app's own Firebase project. BigQuery Data Transfer
    // Service for Google Ads is commonly set up under its own dedicated
    // project (often an auto-generated project id), separate from
    // whatever project runs Firestore/Firebase Auth. Defaults to
    // firebaseProjectId only for the case where someone deliberately put
    // the transfer in the same project; see google-ads/client.ts for where
    // this is actually used.
    googleAdsBigQueryProjectId: process.env.GOOGLE_ADS_BIGQUERY_PROJECT_ID || '',
    // Fixed CEO-role allowlist (comma-separated emails, case-insensitive) —
    // see roles.ts. No admin UI; anyone else who successfully logs in is
    // 'staff'.
    ceoEmails: (process.env.CEO_EMAILS || '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
    // Overview page's AI overview (aiOverview/narrative.ts). Optional: without
    // a key the overview falls back to a template-written summary of the same
    // figures, so the rest of the app never depends on it.
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    // Flash rather than Flash-Lite: the overview has to reason across several
    // figures (why something moved), which Lite does poorly. A "-latest"
    // alias, so a retired model id doesn't break it; pin one if output drifts.
    geminiModel: process.env.GEMINI_MODEL || 'gemini-flash-latest',
    // Zoom Server-to-Server OAuth app credentials — one account-wide app, same
    // model as hubspotServiceKey. Not in `required`: zoom/client.ts throws a
    // clear error the moment something tries to call Zoom without them.
    zoomAccountId: process.env.ZOOM_ACCOUNT_ID || '',
    zoomClientId: process.env.ZOOM_CLIENT_ID || '',
    zoomClientSecret: process.env.ZOOM_CLIENT_SECRET || '',
    // Webflow site API token (CMS read-only), for the website's Videos
    // collection on the Webinars page. Not in `required`: webflow/client.ts
    // throws a clear error when it's missing.
    webflowApiToken: process.env.WEBFLOW_API_TOKEN || '',
    // The one shared workspace: the existing projects/{id} document that holds
    // Ducere's months, costs, imports and AI overviews (see workspace.ts). Not
    // in `required`: the app boots without it, and every workspace route
    // answers 503 with a clear message until it's set.
    defaultProjectId: process.env.DEFAULT_PROJECT_ID || '',
    // Ducere's GA4 property, for the whole app (see gaPropertyId() in
    // google-analytics/googleAnalytics.service.ts). Not in `required`: without
    // it the website figures read as "not connected".
    ga4PropertyId: process.env.GA4_PROPERTY_ID || '',
  })

  return cached
}

// Plain Error, not the real AppError (importing it here would create a
// circular import between env.ts and any module that both configures env
// and wants to throw AppErrors). A missing required env var is a server
// misconfiguration, not a request-shaped error anyway — surfacing as a 500
// via the default error path in `withApi` is correct.
class AppErrorFallback extends Error {}
