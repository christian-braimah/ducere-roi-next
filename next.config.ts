import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  agentRules: false,
  // Don't advertise the framework/version in an `X-Powered-By` header.
  poweredByHeader: false,
  // The app doesn't use next/image, so turn off the Image Optimization API
  // (/_next/image) rather than leave an unused endpoint exposed.
  images: { unoptimized: true },
}

export default nextConfig
