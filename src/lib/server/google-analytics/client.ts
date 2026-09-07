// Single shared GA4 Data API client instance for the whole API — mirrors the
// singleton-on-require pattern in firebaseAdmin.ts, not HubSpot's
// per-call-fetch-then-create pattern in ../hubspot/client.ts.
//
// The difference from HubSpot matters here: HubSpot's client has to fetch a
// per-user API key before it can build an authenticated client, so it can't
// be constructed once at module load. GA4 has no per-user credential at
// all — every user's GA4 calls go out under the same service account
// already used for Firebase Admin. Since there's nothing per-request to
// fetch first, one client built once at module load is all that's ever
// needed.
import { BetaAnalyticsDataClient } from '@google-analytics/data'
import { getServiceAccountCredentials } from '../googleCredentials'

// Same credential resolution as firebaseAdmin.ts: falls back to
// Application Default Credentials on GCP compute, or uses the explicit
// FIREBASE_SERVICE_ACCOUNT_KEY-derived credential (needed on Vercel, which
// has no ADC).
const credentials = getServiceAccountCredentials()
const analyticsDataClient = credentials
  ? new BetaAnalyticsDataClient({ credentials })
  : new BetaAnalyticsDataClient()

export default analyticsDataClient
