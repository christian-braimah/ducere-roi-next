// Validates a period edit and shapes it for the merge-save in
// periods.repo.ts. No imports, so the tests can load it directly.
//
// Media spend is written as a nested object, never as dotted keys:
// Firestore's set(..., { merge: true }) treats a key like
// 'mediaSpend.linkedin' as one literal top-level field name (only update()
// reads dots as paths), so the amount would never reach mediaSpend.linkedin.
// A nested object is merged leaf by leaf, so saving one source leaves the
// other untouched.

export const EDITABLE_FIELDS = new Set(['investment', 'mediaSpend'])

export class PeriodInputError extends Error {}

function finiteAmount(value: unknown, label: string): number {
  const amount = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(amount) || amount < 0) {
    throw new PeriodInputError(`${label} must be a number zero or greater`)
  }
  return amount
}

// Saving a field is what marks it as entered, including a deliberate zero.
export function normalizePeriodInput(body: Record<string, unknown>): Record<string, unknown> {
  const invalidKeys = Object.keys(body).filter((key) => !EDITABLE_FIELDS.has(key))
  if (invalidKeys.length > 0) {
    throw new PeriodInputError(`These fields can't be edited: ${invalidKeys.join(', ')}`)
  }
  if (Object.keys(body).length === 0) {
    throw new PeriodInputError('Nothing to save')
  }

  const data: Record<string, unknown> = {}
  if ('investment' in body) {
    data.investment = finiteAmount(body.investment, 'Investment')
    data.investmentSet = true
  }
  if ('mediaSpend' in body) {
    const media = body.mediaSpend
    if (!media || typeof media !== 'object' || Array.isArray(media)) {
      throw new PeriodInputError('Media spend must be an object')
    }
    const fields = media as Record<string, unknown>
    const mediaSpend: Record<string, number> = {}
    if ('googleAds' in fields) {
      mediaSpend.googleAds = finiteAmount(fields.googleAds, 'Google Ads spend')
      data.googleAdsSet = true
    }
    if ('linkedin' in fields) {
      mediaSpend.linkedin = finiteAmount(fields.linkedin, 'LinkedIn Ads spend')
      data.linkedinSet = true
    }
    if (Object.keys(mediaSpend).length === 0) {
      throw new PeriodInputError('Media spend needs a Google Ads or LinkedIn amount')
    }
    data.mediaSpend = mediaSpend
  }
  return data
}
