/** @jest-environment node */
import nextConfig from '../next.config'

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
})
