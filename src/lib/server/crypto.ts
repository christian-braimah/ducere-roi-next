// App-level encryption for secret material that has to be stored somewhere
// runtime-writable (Firestore) rather than a static env var — e.g. a
// HubSpot API key or LinkedIn OAuth tokens submitted through the app's own
// "connect an integration" flow. AES-256-GCM keyed by TOKEN_ENCRYPTION_KEY
// (see getEnv()), so a doc read (broad `snap.data()`, a Firestore export,
// anyone with read-only IAM) yields ciphertext, not the raw secret.
import crypto from 'crypto'
import { getEnv } from './env'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12 // bytes — the standard/recommended nonce size for GCM

function getKey(): Buffer {
  const key = Buffer.from(getEnv().tokenEncryptionKey, 'base64')
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must decode (base64) to exactly 32 bytes')
  }
  return key
}

// Encodes as `<iv>.<authTag>.<ciphertext>`, each base64 — self-contained so
// decrypt() needs nothing but this string and the key.
export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return [iv, authTag, ciphertext].map((buf) => buf.toString('base64')).join('.')
}

export function decrypt(payload: string): string {
  const [ivB64, authTagB64, ciphertextB64] = payload.split('.')
  if (!ivB64 || !authTagB64 || !ciphertextB64) {
    throw new Error('Malformed encrypted payload')
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivB64, 'base64'))
  decipher.setAuthTag(Buffer.from(authTagB64, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(ciphertextB64, 'base64')), decipher.final()]).toString('utf8')
}
