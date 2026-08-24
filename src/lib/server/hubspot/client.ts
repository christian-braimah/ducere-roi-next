// axios instance pre-configured with HubSpot base URL + auth header injected
// from Secret Manager via ../secrets/hubspotSecret.service.ts
import axios from 'axios'
import { getHubspotToken } from '../secrets/hubspotSecret.service'

export async function createHubspotClient() {
  const token = await getHubspotToken()
  return axios.create({
    baseURL: 'https://api.hubapi.com',
    headers: { Authorization: `Bearer ${token}` },
  })
}
