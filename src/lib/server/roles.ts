// Simple role assignment: a fixed CEO allowlist from env (CEO_EMAILS, see
// env.ts), no admin UI. Anyone else who successfully authenticates is
// 'staff'. This is deliberately server-side-enforced — every route that
// shapes a response by role must call getRole()/requireRole() itself, not
// rely on the frontend choosing not to render a field, since a client could
// otherwise call the API directly and see data meant for the other role.
import { getEnv } from './env'
import { AppError } from './AppError'
import * as usersRepo from './firestore/users.repo'

export type Role = 'ceo' | 'staff'

export function resolveRole(email: string | null | undefined): Role {
  if (!email) return 'staff'
  return getEnv().ceoEmails.includes(email.toLowerCase()) ? 'ceo' : 'staff'
}

// Looks up the caller's role from their users/{uid} doc. Missing/legacy
// docs without a `role` field default to 'staff' — the safe, least-
// privileged option — rather than erroring.
export async function getRole(uid: string): Promise<Role> {
  const user = await usersRepo.getById(uid)
  return user?.role === 'ceo' ? 'ceo' : 'staff'
}

export async function requireRole(uid: string, required: Role): Promise<void> {
  const role = await getRole(uid)
  if (role !== required) {
    throw new AppError(403, `This action requires the ${required} role`)
  }
}
