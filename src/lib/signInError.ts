// What to tell someone whose sign-in failed, from Firebase Auth's error code.
// Firebase answers a wrong email and a wrong password the same way
// (auth/invalid-credential, with email enumeration protection on), so the
// message never says which one was wrong.
export function signInErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : ''
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'Wrong email or password. Check both and try again.'
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes, then try again.'
    case 'auth/network-request-failed':
      return 'We couldn’t reach the sign-in service. Check your connection and try again.'
    case 'auth/user-disabled':
      return 'This account has been turned off. Ask your Grayjoy Digital contact to turn it back on.'
    default:
      return 'Something went wrong while signing you in. Try again in a moment.'
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type SignInFieldErrors = { email?: string; password?: string }

// Checked before asking Firebase, so a blank or mistyped field is named
// beside the field rather than in a browser bubble.
export function validateSignIn(email: string, password: string): SignInFieldErrors {
  const errors: SignInFieldErrors = {}
  if (!email.trim()) errors.email = 'Enter your email address.'
  else if (!EMAIL.test(email.trim())) errors.email = 'Enter an email address like name@example.com.'
  if (!password) errors.password = 'Enter your password.'
  return errors
}
