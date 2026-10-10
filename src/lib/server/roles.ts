// Role recorded on each user's profile (users/{uid}) at first sign-in from
// the CEO_EMAILS allowlist. Not used for access control: the app has one
// shared workspace (see workspace.ts), and every signed-in user can see and
// edit everything in it. Kept so role-based access can be added later (in
// requireAuth or requireWorkspace) without a migration.
import { getEnv } from './env'

export type Role = 'ceo' | 'staff'

export function resolveRole(email: string | null | undefined): Role {
  if (!email) return 'staff'
  return getEnv().ceoEmails.includes(email.toLowerCase()) ? 'ceo' : 'staff'
}
