// Single shared BigQuery client for the whole API — same singleton-on-load
// pattern as google-analytics/client.ts. Google Ads data itself is never
// fetched from the Google Ads API directly; it's synced into BigQuery by
// Google's own BigQuery Data Transfer Service (set up once in the GCP
// console, outside this app), and this client just queries the resulting
// tables.
import { BigQuery } from '@google-cloud/bigquery'
import { getServiceAccountCredentials } from '../googleCredentials'
import { getEnv } from '../env'

// The Ads BigQuery dataset is commonly provisioned under its own dedicated
// GCP project (the transfer setup can auto-create one), not this app's
// Firebase project — so this is deliberately NOT assumed to be
// firebaseProjectId. Falls back to it only if GOOGLE_ADS_BIGQUERY_PROJECT_ID
// is unset, for the (less common) case where the dataset really does live
// in the same project.
export function getBigQueryProjectId(): string {
  return getEnv().googleAdsBigQueryProjectId || getEnv().firebaseProjectId
}

// Same credential resolution as firebaseAdmin.ts/google-analytics's client:
// falls back to Application Default Credentials on GCP compute, or the
// explicit FIREBASE_SERVICE_ACCOUNT_KEY-derived credential (needed on
// Vercel, which has no ADC). The service account needs BigQuery Data Viewer
// + BigQuery Job User granted on the *Ads* project above (cross-project IAM,
// since it's a different project than the one this service account
// natively belongs to) — a manual IAM step, not something this code can do.
const credentials = getServiceAccountCredentials()
const bigQueryClient = new BigQuery({
  projectId: getBigQueryProjectId(),
  ...(credentials ? { credentials } : {}),
})

export default bigQueryClient
