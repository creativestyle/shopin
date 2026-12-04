import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'
import path from 'path'
import { optimizerPatterns } from './lib/image-loader'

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
    // The configured integrations' hosts without a loader of their own (lib/image-loader.ts); the others go through
    // their integration's loader. placehold.co serves the e2e and Storybook fixtures.
    remotePatterns: [
      { protocol: 'https', hostname: 'placehold.co', pathname: '/**' },
      ...optimizerPatterns,
    ],
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
}

export default withNextIntl(nextConfig)
