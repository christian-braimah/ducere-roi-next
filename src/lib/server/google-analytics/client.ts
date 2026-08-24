// Single shared GA4 Data API client instance for the whole API — mirrors the
// singleton-on-require pattern in firebaseAdmin.ts, not HubSpot's
// per-call-fetch-then-create pattern in ../hubspot/client.ts.
//
// The difference from HubSpot matters here: HubSpot's client has to fetch a
// per-user API key from Secret Manager before it can build an authenticated
// client, so it can't be constructed once at module load. GA4 has no
// per-user credential at all — every user's GA4 calls go out under the same
// GCP service account already used for Firebase Admin, via Application
// Default Credentials. Since there's nothing per-request to fetch first, one
// client built once at module load is all that's ever needed.
import { BetaAnalyticsDataClient } from '@google-analytics/data'

// No explicit credentials/keyFilename passed: like firebase-admin, this
// client falls back to Application Default Credentials (the service
// account attached to the Cloud Run/GCP environment in production, or
// `gcloud auth application-default login` / GOOGLE_APPLICATION_CREDENTIALS
// locally) — so no key file appears here either.
const analyticsDataClient = new BetaAnalyticsDataClient()

export default analyticsDataClient
