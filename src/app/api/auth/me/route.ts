import { NextResponse, type NextRequest } from 'next/server'
import { withApi } from '@/lib/server/withApi'
import { requireAuth } from '@/lib/server/auth'
import { resolveRole } from '@/lib/server/roles'
import * as usersRepo from '@/lib/server/firestore/users.repo'

// GET /api/auth/me — looks up users/{uid}; creates a minimal profile on
// first access since Firebase Auth (not this API) owns account creation.
// `role` is computed once here (see roles.ts) and stored, so the frontend
// gets it for free in this same response.
export const GET = withApi(async (request: NextRequest) => {
  const { uid, firebaseUser } = await requireAuth(request)

  let user = await usersRepo.getById(uid)
  if (!user) {
    user = await usersRepo.create(uid, { email: firebaseUser.email, role: resolveRole(firebaseUser.email) })
  }

  return NextResponse.json(user)
})
