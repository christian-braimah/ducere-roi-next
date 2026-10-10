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
import { createLimiter } from '../concurrency'

// Same credential resolution as firebaseAdmin.ts: falls back to
// Application Default Credentials on GCP compute, or uses the explicit
// FIREBASE_SERVICE_ACCOUNT_KEY-derived credential (needed on Vercel, which
// has no ADC).
const credentials = getServiceAccountCredentials()
const dataClient = credentials
  ? new BetaAnalyticsDataClient({ credentials })
  : new BetaAnalyticsDataClient()

// GA4 allows a standard property 10 report requests running at once (Analytics
// 360: 50); more fail with 429 RESOURCE_EXHAUSTED. One Website page load asks
// for 9 reports for its range and 9 for the previous period, and the Ads
// sessions, the Alerts check and the AI overview's facts can overlap with it.
// Every report goes through this client, so they all share one queue, at most
// GA4_MAX_CONCURRENT_REPORTS in flight per server instance; the rest wait
// their turn (first asked, first started). 5 is half the property's quota, so
// even two server instances serving at the same moment stay within it, with
// room for anything else reading the property.
export const GA4_MAX_CONCURRENT_REPORTS = 5
const limitReports = createLimiter(GA4_MAX_CONCURRENT_REPORTS)

type RunReportRequest = Parameters<BetaAnalyticsDataClient['runReport']>[0]

// The one method this app uses, same arguments, result and errors, queued.
const analyticsDataClient = {
  runReport: (request: RunReportRequest) => limitReports(() => dataClient.runReport(request)),
}

export default analyticsDataClient
