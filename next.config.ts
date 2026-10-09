import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'

// The API's origin when the frontend calls a separate backend
// (NEXT_PUBLIC_API_BASE_URL, see services/apiClient.ts); same-origin otherwise.
function apiOrigin(): string | null {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL
  if (!base) return null
  try {
    return new URL(base).origin
  } catch {
    return null
  }
}

// Every origin the browser talks to. Sign-in is email/password only, and
// services/firebase.ts leaves out the popup/redirect resolver, so Firebase
// Auth needs just its two REST hosts — no apis.google.com script or
// auth-domain iframe. Fonts are self-hosted by next/font. Images: webinar
// covers and link-preview images come from the website's Webflow CDN, or the
// website itself for a relative og:image.
const csp = [
  "default-src 'self'",
  // 'unsafe-inline': the App Router's inline bootstrap scripts and
  // next-themes' theme script. A nonce would make every page dynamic.
  // 'unsafe-eval' is only for dev (React Refresh).
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  // Inline style attributes from recharts, sonner and the UI components.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https://cdn.prod.website-files.com https://www.ducerewealth.com",
  "font-src 'self'",
  [
    "connect-src 'self'",
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    apiOrigin(),
    isDev ? 'ws:' : null,
  ]
    .filter(Boolean)
    .join(' '),
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const securityHeaders = [
  // Report-only for now: violations show in the browser console without
  // blocking anything. Switch the key to Content-Security-Policy once a
  // deploy has run clean (sign-in, every page, uploads, images).
  { key: 'Content-Security-Policy-Report-Only', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  },
  { key: 'X-Frame-Options', value: 'DENY' },
]

const nextConfig: NextConfig = {
  agentRules: false,
  // Don't advertise the framework/version in an `X-Powered-By` header.
  poweredByHeader: false,
  // The app doesn't use next/image, so turn off the Image Optimization API
  // (/_next/image) rather than leave an unused endpoint exposed.
  images: { unoptimized: true },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
