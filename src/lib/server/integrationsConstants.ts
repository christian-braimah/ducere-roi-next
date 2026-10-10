// Shared across the /api/integrations routes.
export const PROVIDERS = ['hubspot', 'google-analytics', 'google-ads'] as const
export type Provider = (typeof PROVIDERS)[number]

// The route/PROVIDERS spelling is kebab-case ('google-analytics', matching
// the URL segment), but the Firestore field on integrations/workspace is
// camelCase ('googleAnalytics', matching the JS identifier convention used
// everywhere else this integration is touched). hubspot doesn't need this
// mapping because its route segment and Firestore field happen to be
// spelled the same way.
export const PROVIDER_FIELD: Record<Provider, string> = {
  hubspot: 'hubspot',
  'google-analytics': 'googleAnalytics',
  'google-ads': 'googleAds',
}
