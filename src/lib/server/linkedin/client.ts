// axios instance pre-configured with LinkedIn Marketing API base URL.
// Unlike HubSpot's client, this doesn't fetch anything from Secret Manager
// itself — the caller passes the access token in (kept simple; token
// storage/retrieval is the caller's concern, see linkedin.service.ts).
import axios from 'axios'

export function createLinkedInClient(accessToken: string) {
  return axios.create({
    baseURL: 'https://api.linkedin.com',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}
