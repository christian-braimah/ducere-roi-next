// axios instance pre-configured with HubSpot base URL + auth header, from
// a single account-wide Service Key/Private App token (HUBSPOT_SERVICE_KEY,
// see env.ts) rather than a per-user credential — this app only ever talks
// to one HubSpot account.
import axios from 'axios'
import { AppError } from '../AppError'
import { getEnv } from '../env'

export function createHubspotClient() {
  const token = getEnv().hubspotServiceKey
  if (!token) {
    throw new AppError(500, 'HubSpot is not configured (missing HUBSPOT_SERVICE_KEY)')
  }

  return axios.create({
    baseURL: 'https://api.hubapi.com',
    headers: { Authorization: `Bearer ${token}` },
  })
}
