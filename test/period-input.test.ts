import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, it } from 'node:test'
import { normalizePeriodInput, PeriodInputError } from '../src/lib/server/periodInput.ts'

describe('period input', () => {
  it('writes media spend as a nested object, never dotted keys', () => {
    const data = normalizePeriodInput({ mediaSpend: { linkedin: 500 } })
    assert.deepEqual(data, { mediaSpend: { linkedin: 500 }, linkedinSet: true })
    assert.equal(Object.keys(data).some((key) => key.includes('.')), false)
  })

  it('marks a deliberate zero as entered', () => {
    assert.deepEqual(normalizePeriodInput({ investment: 0 }), { investment: 0, investmentSet: true })
  })

  it('saves both media sources when both are sent', () => {
    assert.deepEqual(normalizePeriodInput({ mediaSpend: { googleAds: 120, linkedin: '80' } }), {
      mediaSpend: { googleAds: 120, linkedin: 80 },
      googleAdsSet: true,
      linkedinSet: true,
    })
  })

  it('rejects bad input', () => {
    assert.throws(() => normalizePeriodInput({}), PeriodInputError)
    assert.throws(() => normalizePeriodInput({ commentary: 'x' }), /can't be edited: commentary/)
    assert.throws(() => normalizePeriodInput({ investment: -1 }), /zero or greater/)
    assert.throws(() => normalizePeriodInput({ investment: 'abc' }), /zero or greater/)
    assert.throws(() => normalizePeriodInput({ mediaSpend: {} }), /Google Ads or LinkedIn/)
    assert.throws(() => normalizePeriodInput({ mediaSpend: [1] }), /must be an object/)
  })

  // periods.repo.ts saves with set(..., { merge: true }). Checks, with the
  // Firestore SDK's own serializer (offline, no network), that the saved
  // shape updates only mediaSpend.linkedin and leaves googleAds alone.
  it('merge-saves only the sent media field in Firestore', () => {
    const require = createRequire(import.meta.url)
    const document = require(path.resolve('node_modules/@google-cloud/firestore/build/src/document.js'))
    const mask = document.DocumentMask.fromObject(normalizePeriodInput({ mediaSpend: { linkedin: 500 } })).toProto()
    assert.deepEqual([...mask.fieldPaths].sort(), ['linkedinSet', 'mediaSpend.linkedin'])
  })
})
