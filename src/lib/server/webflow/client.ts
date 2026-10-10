// axios instance for the Webflow Data API (v2), from a single site API token
// (WEBFLOW_API_TOKEN, see env.ts) with CMS read-only access. Same "one
// account-wide credential, set at deploy time" model as hubspot/client.ts.
import axios, { isAxiosError } from 'axios'
import { AppError } from '../AppError'
import { getEnv } from '../env'

export function createWebflowClient() {
  const token = getEnv().webflowApiToken
  if (!token) {
    throw new AppError(500, 'Webflow is not configured (missing WEBFLOW_API_TOKEN)')
  }
  return axios.create({
    baseURL: 'https://api.webflow.com/v2',
    headers: { Authorization: `Bearer ${token}` },
  })
}

// Webflow reports errors as { message, code }; that text is logged, and the
// response only says which HTTP status Webflow gave. Always an upstream
// failure (502) from the caller's point of view.
export function toWebflowError(err: unknown): AppError {
  if (err instanceof AppError) return err
  const status = isAxiosError(err) ? err.response?.status : undefined
  const message = isAxiosError(err) ? err.response?.data?.message || err.message : String(err)
  console.error(`Webflow request failed${status ? ` (HTTP ${status})` : ''}: ${message}`)
  return new AppError(502, `Webflow request failed${status ? ` (HTTP ${status})` : ''}`, { upstreamStatus: status })
}
