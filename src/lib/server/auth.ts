// Authentication gate for every protected route handler — the Route Handler
// equivalent of the old Express `verifyIdToken` middleware. Call
// `requireAuth(request)` at the top of any handler that needs a verified
// caller; it either returns `{ uid, firebaseUser }` or throws an AppError
// that `withApi` turns into the right HTTP response.
//
// This does NOT do authentication itself (sign-up/login/password reset are
// handled client-side by the Firebase Auth SDK). Its only job is to check
// that the request carries a Firebase ID token that Firebase itself issued,
// and that it hasn't expired or been tampered with, then hand the verified
// uid downstream.
import type { NextRequest } from 'next/server'
import type { DecodedIdToken } from 'firebase-admin/auth'
import { AppError } from './AppError'
import { getAuth } from './firebaseAdmin'

export type AuthContext = {
  uid: string
  firebaseUser: DecodedIdToken
}

export async function requireAuth(request: NextRequest): Promise<AuthContext> {
  // Expect `Authorization: Bearer <idToken>` exactly — no token, or any
  // other scheme, is rejected before we even talk to Firebase.
  const [scheme, token] = (request.headers.get('authorization') || '').split(' ')
  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'Missing bearer token')
  }

  let decoded: DecodedIdToken
  try {
    // verifyIdToken cryptographically verifies the token's signature against
    // Google's public keys and checks issuer/audience/expiry — this is the
    // entire security boundary for "who is making this request". A raw JWT
    // decode (without verification) would let anyone hand-craft a token
    // claiming to be any uid.
    decoded = await getAuth().verifyIdToken(token)
  } catch {
    // Covers expired tokens, malformed tokens, and tokens signed for a
    // different Firebase project — all treated the same (401) so we don't
    // leak which case it was.
    throw new AppError(401, 'Invalid or expired token')
  }

  // uid is the only identity signal any handler should trust. It is NEVER
  // taken from the request body or query string — clients cannot claim to
  // be another user by passing a different uid in JSON.
  return { uid: decoded.uid, firebaseUser: decoded }
}
