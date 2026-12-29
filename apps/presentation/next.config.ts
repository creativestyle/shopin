import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'
import path from 'path'
// Checks the image CDN setting when dev, build and start load this file; a malformed one stops them with the
// variable named. The bundles keep the values of the build, so start must get the same ones.
import './lib/image-loader'
import { hasServerActionsKey } from './lib/server-actions-key'

if (
  !hasServerActionsKey(process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY) &&
  process.env.NODE_ENV === 'production'
) {
  console.warn(
    'NEXT_SERVER_ACTIONS_ENCRYPTION_KEY is not set: this build gets a key of its own, so instances of another build cannot run its Server Actions. See .env.example.'
  )
}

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
