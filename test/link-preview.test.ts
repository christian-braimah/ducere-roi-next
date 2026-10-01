import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isAllowedUrl, parsePreview } from '../src/lib/server/linkPreview.ts'

describe('isAllowedUrl', () => {
  it('allows the firm’s site and its subdomains', () => {
    assert.ok(isAllowedUrl('https://ducerewealth.com/advisors'))
    assert.ok(isAllowedUrl('https://www.ducerewealth.com/'))
  })

  it('rejects anything else', () => {
    for (const url of [
      'https://example.com/',
      'https://ducerewealth.com.evil.test/',
      'https://notducerewealth.com/',
      'ftp://ducerewealth.com/',
      'https://user:pass@ducerewealth.com/',
      'https://ducerewealth.com:8080/',
      '/advisors',
    ]) {
      assert.equal(isAllowedUrl(url), null, url)
    }
  })
})

describe('parsePreview', () => {
  it('reads Open Graph tags and resolves a relative image', () => {
    const html = `<html><head>
      <title>Fallback</title>
      <meta property="og:title" content="Our Firm &amp; Team">
      <meta content='Who we are.' property='og:description'>
      <meta property="og:image" content="/images/cover.png">
    </head><body><meta property="og:title" content="ignored"></body></html>`
    assert.deepEqual(parsePreview(html, 'https://ducerewealth.com/our-firm'), {
      url: 'https://ducerewealth.com/our-firm',
      title: 'Our Firm & Team',
      description: 'Who we are.',
      image: 'https://ducerewealth.com/images/cover.png',
      siteName: null,
    })
  })

  it('falls back to <title> and the meta description', () => {
    const html = '<head><title>Advisors | Ducere</title><meta name="description" content="Meet the team"></head>'
    const preview = parsePreview(html, 'https://ducerewealth.com/advisors')
    assert.equal(preview.title, 'Advisors | Ducere')
    assert.equal(preview.description, 'Meet the team')
    assert.equal(preview.image, null)
  })

  it('ignores a non-web image URL', () => {
    const html = '<head><meta property="og:image" content="javascript:alert(1)"></head>'
    assert.equal(parsePreview(html, 'https://ducerewealth.com/').image, null)
  })
})
