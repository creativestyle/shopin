/** @jest-environment node */
import nextConfig from '../next.config'

describe('next.config', () => {
  it("lets Next's optimizer fetch no remote image: only local assets go through it", () => {
    expect(nextConfig.images?.remotePatterns ?? []).toEqual([])
    expect(nextConfig.images?.domains ?? []).toEqual([])
  })
})
