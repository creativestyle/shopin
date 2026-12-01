import { frontendUrl } from './frontend-url'

describe("the storefront's origin", () => {
  it('has a local default only outside production', () => {
    expect(frontendUrl({ FRONTEND_URL: 'https://shop.example' })).toBe(
      'https://shop.example'
    )
    expect(frontendUrl({ NODE_ENV: 'development' })).toBe(
      'http://localhost:3000'
    )
    expect(() => frontendUrl({ NODE_ENV: 'production' })).toThrow(
      /FRONTEND_URL is not set/
    )
    expect(() =>
      frontendUrl({ NODE_ENV: 'production', FRONTEND_URL: '  ' })
    ).toThrow(/FRONTEND_URL is not set/)
  })
})
