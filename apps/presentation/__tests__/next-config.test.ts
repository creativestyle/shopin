/** @jest-environment node */
import nextConfig from '../next.config'
import { BFF_WRITE_TIMEOUT_MS } from '../lib/bff/core/bff-fetch'

describe('next.config', () => {
  it("lets Next's optimizer fetch no remote image: only local assets go through it", () => {
    expect(nextConfig.images?.remotePatterns ?? []).toEqual([])
    expect(nextConfig.images?.domains ?? []).toEqual([])
  })

  it('stops dev and build on a malformed image CDN setting, naming the variable', () => {
    const saved = { ...process.env }
    process.env.NEXT_PUBLIC_IMAGE_CDN_URL = 'https://cdn.example/w_{width}/'
    process.env.NEXT_PUBLIC_IMAGE_CDN_HOSTS = 'media.example'
    try {
      expect(() =>
        jest.isolateModules(() => require('../next.config'))
      ).toThrow('NEXT_PUBLIC_IMAGE_CDN_URL')
    } finally {
      process.env = saved
    }
  })

  describe('the rewrite from /bff to the BFF', () => {
    const rewrites = async (env: Record<string, string>) => {
      const { NEXT_BFF_INTERNAL_URL: _, ...rest } = process.env
      const replaced = jest.replaceProperty(process, 'env', { ...rest, ...env })
      try {
        return await nextConfig.rewrites!()
      } finally {
        replaced.restore()
      }
    }
    const to = (bff: string) => [
      { source: '/bff/:path*', destination: `${bff}/:path*` },
    ]
    const internal = { NEXT_BFF_INTERNAL_URL: 'http://localhost:4000/bff/' }

    it('waits longer than bffFetch gives a write', () => {
      expect(nextConfig.experimental?.proxyTimeout).toBeGreaterThan(
        BFF_WRITE_TIMEOUT_MS
      )
    })

    it('goes to NEXT_BFF_INTERNAL_URL in development', async () => {
      expect(await rewrites({ NODE_ENV: 'development', ...internal })).toEqual(
        to('http://localhost:4000/bff')
      )
    })

    it('ignores NEXT_BFF_REWRITE_URL in development, as server renders do', async () => {
      expect(
        await rewrites({
          NODE_ENV: 'development',
          ...internal,
          NEXT_BFF_REWRITE_URL: 'http://localhost:4100/bff',
        })
      ).toEqual(to('http://localhost:4000/bff'))
    })

    it('is not in a production build, also when NEXT_BFF_INTERNAL_URL is set', async () => {
      expect(await rewrites({ NODE_ENV: 'production' })).toEqual([])
      expect(await rewrites({ NODE_ENV: 'production', ...internal })).toEqual(
        []
      )
    })

    it('is in a production build made with NEXT_BFF_REWRITE_URL', async () => {
      expect(
        await rewrites({
          NODE_ENV: 'production',
          ...internal,
          NEXT_BFF_REWRITE_URL: 'http://localhost:4100/bff',
        })
      ).toEqual(to('http://localhost:4100/bff'))
    })
  })
})
