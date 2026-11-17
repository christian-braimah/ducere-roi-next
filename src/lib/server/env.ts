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
  linkedinClientId: string
  linkedinClientSecret: string
  linkedinOrganizationId: string
  linkedinApiVersion: string
  linkedinScopes: string[]
  workspaceProjectId: string
  ga4PropertyId: string
  cronSecret: string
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
    // The one shared Ducere workspace (a projects/{id} document) that every
    // signed-in person works in, rather than each owning a project. Unset,
    // each person sees only projects they own (the old model). Who may sign
    // in at all is decided later (domain and named emails, then roles).
    workspaceProjectId: process.env.DEFAULT_PROJECT_ID || '',
    // The workspace's GA4 property, shared by everyone. Unset, each person's
    // own connection (integrations/{uid}.googleAnalytics) is used instead.
    ga4PropertyId: process.env.GA4_PROPERTY_ID || '',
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
    // LinkedIn developer app (Community Management API product). Only the
    // app's own client id/secret live here — the access token itself is a
    // member token minted by a Page admin through OAuth and stored per
    // workspace in firestore/linkedinAuth.repo.ts, because LinkedIn has no
    // account-wide server credential for Page analytics. Not in `required`:
    // linkedin/client.ts throws a clear error when they're missing.
    linkedinClientId: process.env.LINKEDIN_CLIENT_ID || '',
    linkedinClientSecret: process.env.LINKEDIN_CLIENT_SECRET || '',
    // The numeric id of the Ducere Wealth LinkedIn Page the app reads.
    linkedinOrganizationId: process.env.LINKEDIN_ORGANIZATION_ID || '',
    // LinkedIn's versioned REST API pins the response shape to a YYYYMM
    // version, sent on every request. Versions are supported for about a
    // year, so this is bumped deliberately rather than tracking "latest" —
    // a silent bump is how field names change underneath you.
    linkedinApiVersion: process.env.LINKEDIN_API_VERSION || '202610',
    // Optional override for the OAuth scopes requested at the consent
    // screen (comma-separated). Which names an app may request depends on
    // its LinkedIn product and tier, and one wrong name fails the whole
    // flow — see linkedin/client.ts for the default.
    linkedinScopes: (process.env.LINKEDIN_SCOPES || '')
      .split(',')
      .map((scope) => scope.trim())
      .filter(Boolean),
    // Shared secret the scheduler presents to api/cron/* as a bearer token.
    // A scheduled run has no signed-in user, so this is the only thing
    // standing between the job and the open internet; unset, those routes
    // refuse to run at all rather than defaulting to open.
    cronSecret: process.env.CRON_SECRET || '',
  })

  return cached
}

// Plain Error, not the real AppError (importing it here would create a
// circular import between env.ts and any module that both configures env
// and wants to throw AppErrors). A missing required env var is a server
// misconfiguration, not a request-shaped error anyway — surfacing as a 500
// via the default error path in `withApi` is correct.
class AppErrorFallback extends Error {}
