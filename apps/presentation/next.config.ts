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
  // The browser calls the BFF under /bff on this origin. Development sends it there; in production the ingress does,
  // because `next build` writes the target into the build. NEXT_BFF_REWRITE_URL puts it in, for a build run locally.
  rewrites: async () => {
    const bff =
      process.env.NODE_ENV === 'development'
        ? process.env.NEXT_BFF_INTERNAL_URL
        : process.env.NEXT_BFF_REWRITE_URL
    return bff
      ? [
          {
            source: '/bff/:path*',
            destination: `${bff.replace(/\/+$/, '')}/:path*`,
          },
        ]
      : []
  },
  // Next's rewrite gives up after 30 s by default: it must outlast bffFetch's own limit on a write (60 s)
  experimental: { proxyTimeout: 65_000 },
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
