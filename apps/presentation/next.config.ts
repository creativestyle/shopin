import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'
import path from 'path'
// Checks the image CDN setting when dev, build and start load this file; a malformed one stops them with the
// variable named. The bundles keep the values of the build, so start must get the same ones.
import './lib/image-loader'

const withNextIntl = createNextIntlPlugin()
const svgLoader = {
  loader: '@svgr/webpack',
  options: {
    svgProps: {
      'aria-hidden': true,
      'focusable': false,
    },
  },
}

const nextConfig: NextConfig = {
  // Pino and pino-pretty must be externalized for Next.js server (see pino docs)
  serverExternalPackages: ['pino', 'pino-pretty'],
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  reactCompiler: true,
  experimental: {
    // The E2E storefronts share one build folder but not one BFF: each keeps its cached pages in its own memory
    isrFlushToDisk: process.env.E2E_TEST !== 'true',
  },
  turbopack: {
    rules: {
      '*.svg': {
        loaders: [svgLoader],
        as: '*.js',
      },
    },
  },
  images: {
    // No remote host: remote images go through their integration's loader, the image CDN or load unoptimised
    // (lib/image-loader.ts), so the storefront server never resizes them. Only local assets use Next's optimizer.
    remotePatterns: [],
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
}

export default withNextIntl(nextConfig)
