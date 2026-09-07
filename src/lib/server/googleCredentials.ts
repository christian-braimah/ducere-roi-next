// Shared service-account credential resolution for every Google client in
// this app (Firebase Admin, GA4 Data API).
//
// On GCP compute (Cloud Run) these clients fall back to Application Default
// Credentials automatically — no key file needed. Vercel has no equivalent,
// so FIREBASE_SERVICE_ACCOUNT_KEY carries an explicit base64-encoded
// service-account JSON key instead. One service account covers both
// Firestore/Auth admin access and GA4 Data API access (it must also be
// granted Viewer on each GA4 property in Google Analytics Admin).
import { existsSync } from 'fs'

export type ServiceAccountCredentials = {
  client_email: string
  private_key: string
  [key: string]: unknown
}

// GOOGLE_APPLICATION_CREDENTIALS is local-dev-only (a path to a gitignored
// service-account file) — it must never be set in a deployed environment.
// If it IS set there anyway (e.g. copy-pasted wholesale from .env.local
// into a hosting provider's env var UI) and the file doesn't exist, every
// Google client's default ADC discovery throws a raw ENOENT/lstat crash
// instead of falling through to FIREBASE_SERVICE_ACCOUNT_KEY below. Strip
// it proactively so a stale/bad path can never take priority over the
// explicit credential this app actually wants to use.
if (process.env.GOOGLE_APPLICATION_CREDENTIALS && !existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
  console.warn(
    `GOOGLE_APPLICATION_CREDENTIALS points to a nonexistent file (${process.env.GOOGLE_APPLICATION_CREDENTIALS}) — ignoring it. This var should only be set for local dev; remove it from deployed environments and set FIREBASE_SERVICE_ACCOUNT_KEY instead.`,
  )
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS
}

let cached: ServiceAccountCredentials | null | undefined

export function getServiceAccountCredentials(): ServiceAccountCredentials | undefined {
  if (cached === undefined) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
    cached = raw ? (JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as ServiceAccountCredentials) : null
  }
  return cached ?? undefined
}
