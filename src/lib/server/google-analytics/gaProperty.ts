// The GA4 property whose figures a person sees: the workspace's shared
// property (GA4_PROPERTY_ID) when it's set, so everyone sees the same
// website figures without connecting GA4 themselves; otherwise their own
// connection (integrations/{uid}.googleAnalytics), as before.
import { getEnv } from '../env'
import * as integrationsRepo from '../firestore/integrations.repo'

export async function getGaPropertyId(uid: string): Promise<string | null> {
  const shared = getEnv().ga4PropertyId
  if (shared) return shared
  const integration = await integrationsRepo.getIntegration(uid, 'googleAnalytics')
  return integration?.connected && integration.propertyId ? String(integration.propertyId) : null
}

/** Whether website figures come from the workspace's shared property. */
export function hasSharedGaProperty(): boolean {
  return Boolean(getEnv().ga4PropertyId)
}
