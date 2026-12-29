import { providerPageUrl } from '../provider-page'

let mockBffUrl = ''
jest.mock('@/lib/bff/core/bff-utils-client', () => ({
  getBffClientUrl: () => mockBffUrl,
}))

describe('providerPageUrl', () => {
  it.each([
    [
      'an absolute URL as it is',
      'https://bff.example/bff',
      'https://provider.example/authorize?state=s',
      'https://provider.example/authorize?state=s',
    ],
    [
      "a path on the BFF's own URL",
      'https://bff.example/bff',
      'mock-auth/social/consent?state=s',
      'https://bff.example/bff/mock-auth/social/consent?state=s',
    ],
    [
      "a path on the BFF served under the storefront's origin",
      '/bff',
      'mock-auth/social/consent?state=s',
      `${window.location.origin}/bff/mock-auth/social/consent?state=s`,
    ],
  ])('leads to %s', (_, bffUrl, url, expected) => {
    mockBffUrl = bffUrl

    expect(providerPageUrl(url)).toBe(expected)
  })
})
