// axios instance pre-configured with HubSpot base URL + auth header, from
// a single account-wide Service Key/Private App token (HUBSPOT_SERVICE_KEY,
// see env.ts) rather than a per-user credential — this app only ever talks
// to one HubSpot account.
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { AppError } from '../AppError'
import { getEnv } from '../env'

export function createHubspotClient() {
  const token = getEnv().hubspotServiceKey
  if (!token) {
    throw new AppError(500, 'HubSpot is not configured (missing HUBSPOT_SERVICE_KEY)')
  }

  const client = axios.create({
    baseURL: 'https://api.hubapi.com',
    headers: { Authorization: `Bearer ${token}` },
    // Fail a hung HubSpot request instead of leaving the route waiting
    // indefinitely. Applies per attempt, so each 429 retry below gets its own
    // window.
    timeout: REQUEST_TIMEOUT_MS,
  })

  // HubSpot rate-limits per second (the CRM search API especially — verified
  // against this portal: 12 concurrent searches returned 7 × 429 "You have
  // reached your secondly limit"). The AI overview's quarter comparison fans
  // out many searches at once, so a 429 is retried with backoff instead of
  // surfacing as missing data.
  client.interceptors.response.use(undefined, async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { hubspotRetries?: number }) | undefined
    if (!config || error.response?.status !== 429) throw error
    const attempt = (config.hubspotRetries ?? 0) + 1
    if (attempt > MAX_RATE_LIMIT_RETRIES) throw error
    config.hubspotRetries = attempt
    const retryAfterSeconds = Number(error.response.headers['retry-after'])
    const delayMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? retryAfterSeconds * 1000
      : 1000 * attempt + Math.random() * 500
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    return client(config)
  })

  return client
}

const MAX_RATE_LIMIT_RETRIES = 5
const REQUEST_TIMEOUT_MS = 15_000
