// Single shared BigQuery client for the whole API — same singleton-on-load
// pattern as google-analytics/client.ts. Google Ads data itself is never
// fetched from the Google Ads API directly; it's synced into BigQuery by
// Google's own BigQuery Data Transfer Service (set up once in the GCP
// console, outside this app), and this client just queries the resulting
// tables.
import { BigQuery } from '@google-cloud/bigquery'
import { getServiceAccountCredentials } from '../googleCredentials'
import { getEnv } from '../env'

// Same credential resolution as firebaseAdmin.ts/google-analytics's client:
// falls back to Application Default Credentials on GCP compute, or the
// explicit FIREBASE_SERVICE_ACCOUNT_KEY-derived credential (needed on
// Vercel, which has no ADC). The service account needs BigQuery Data Viewer
// + BigQuery Job User granted on the project holding the Ads transfer
// dataset — a manual IAM step, not something this code can do.
const credentials = getServiceAccountCredentials()
const bigQueryClient = new BigQuery({
  projectId: getEnv().firebaseProjectId,
  ...(credentials ? { credentials } : {}),
})

export default bigQueryClient
