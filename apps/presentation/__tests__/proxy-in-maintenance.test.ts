/**
 * @jest-environment node
 */
import { NextRequest, NextResponse } from 'next/server'
import { createDraftToken } from '@core/draft-token'

// The switch is read when the proxy loads
process.env.MAINTENANCE_MODE = 'true'
process.env.MAINTENANCE_BYPASS_SECRET = 'a-bypass-secret-of-at-least-32-chars'
jest.mock('@/lib/integrations.generated', () => ({ cmsPreview: null }))
jest.mock('next-intl/middleware', () => ({
  __esModule: true,
  // A German browser on an unprefixed path is redirected to its language
  default: () => (request: NextRequest) =>
    request.headers.get('accept-language') === 'de'
      ? NextResponse.redirect(new URL('/de', request.url))
      : NextResponse.next(),
}))
jest.mock('@/lib/draft-mode', () => {
  const { verifyDraftToken } = require('@core/draft-token')
  return {
    DRAFT_COOKIE_MAX_AGE_SEC: 3600,
    isSiteHttps: () => true,
    isPreviewTokenValid: (token: string | undefined) =>
      !!token && verifyDraftToken(token, 'proxy-test-secret', 3600),
  }
})

// After the switch: imports are hoisted above it
const proxy: typeof import('../proxy').default = require('../proxy').default

afterAll(() => {
  delete process.env.MAINTENANCE_MODE
  delete process.env.MAINTENANCE_BYPASS_SECRET
})

it('answers a page with the maintenance page in its language', async () => {
  const res = proxy(new NextRequest('http://localhost/de/p/hemd'))
  expect(res.status).toBe(503)
  expect(res.headers.get('retry-after')).toBe('3600')
  expect(await res.text()).toContain('<html lang="de-DE">')
})

it("answers an unprefixed path in the browser's language", async () => {
  const res = proxy(
    new NextRequest('http://localhost/', {
      headers: { 'accept-language': 'de' },
    })
  )
  expect(res.status).toBe(503)
  expect(await res.text()).toContain('<html lang="de-DE">')
})

it('lets a verified preview session through, by link or by cookie', () => {
  const token = createDraftToken('proxy-test-secret', 1800)
  const link = proxy(
    new NextRequest(`http://localhost/en/preview/slug?__pt=${token}`)
  )
  const cookie = proxy(
    new NextRequest('http://localhost/en/about-us', {
      headers: { cookie: `preview_token=${token}` },
    })
  )
  expect(link.status).toBe(200)
  expect(cookie.status).toBe(200)
})

it('serves the maintenance page for a forged preview token', () => {
  const res = proxy(
    new NextRequest('http://localhost/en/preview/slug?__pt=9999999999.forged')
  )
  expect(res.status).toBe(503)
})

it("marks the bypass cookie Secure on the site's HTTPS setting", () => {
  const res = proxy(
    new NextRequest(
      `http://localhost/en?maintenance_bypass=${process.env.MAINTENANCE_BYPASS_SECRET}`
    )
  )
  expect(res.status).toBe(307)
  expect(res.headers.get('set-cookie')).toMatch(/Secure/i)
})

it.each([
  '/en/checkout/payment/return?paymentId=p-1',
  '/en/checkout/complete?orderId=o-1&token=t',
  '/de/demo/payment/p-1',
])(
  'lets %s through: it finishes a payment started before the switch',
  (path) => {
    expect(proxy(new NextRequest(`http://localhost${path}`)).status).toBe(200)
  }
)

it.each([
  '/en/checkout/payment',
  '/en/checkout',
  '/de/demo/payment/p-1/x',
  '/en/checkout/payment/return-x',
])('serves the maintenance page on %s', (path) => {
  expect(proxy(new NextRequest(`http://localhost${path}`)).status).toBe(503)
})
