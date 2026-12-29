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

  describe('the Server Actions key', () => {
    const load = (env: Record<string, string>) => {
      const saved = process.env
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      process.env = { ...saved, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: '', ...env }
      try {
        jest.isolateModules(() => require('../next.config'))
        return warn.mock.calls.join()
      } finally {
        process.env = saved
        warn.mockRestore()
      }
    }

    it('stops the build when malformed, naming the variable', () => {
      expect(() =>
        load({ NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: 'too-short' })
      ).toThrow('NEXT_SERVER_ACTIONS_ENCRYPTION_KEY')
    })

    it('warns when missing in production, and only then', () => {
      const name = 'NEXT_SERVER_ACTIONS_ENCRYPTION_KEY'
      const key = Buffer.alloc(32).toString('base64')
      expect(load({ NODE_ENV: 'production' })).toContain(name)
      expect(load({ NODE_ENV: 'production', [name]: key })).toBe('')
      expect(load({ NODE_ENV: 'development' })).toBe('')
    })
  })
})
