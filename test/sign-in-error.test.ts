import { test } from 'node:test'
import assert from 'node:assert/strict'
import { signInErrorMessage, validateSignIn } from '../src/lib/signInError.ts'

test('wrong email and wrong password read the same', () => {
  const wrong = signInErrorMessage({ code: 'auth/invalid-credential' })
  assert.match(wrong, /Wrong email or password/)
  assert.equal(signInErrorMessage({ code: 'auth/wrong-password' }), wrong)
  assert.equal(signInErrorMessage({ code: 'auth/user-not-found' }), wrong)
})

test('rate limiting and network errors get their own message', () => {
  assert.match(signInErrorMessage({ code: 'auth/too-many-requests' }), /Too many attempts/)
  assert.match(signInErrorMessage({ code: 'auth/network-request-failed' }), /connection/)
})

test('unknown errors never leak the raw Firebase text', () => {
  assert.match(signInErrorMessage(new Error('Firebase: Error (auth/internal-error).')), /Something went wrong/)
  assert.match(signInErrorMessage(null), /Something went wrong/)
})

test('fields are checked before signing in', () => {
  assert.deepEqual(validateSignIn('', ''), { email: 'Enter your email address.', password: 'Enter your password.' })
  assert.match(validateSignIn('not-an-email', 'x').email ?? '', /like name@example.com/)
  assert.deepEqual(validateSignIn(' a@b.co ', 'secret'), {})
})
