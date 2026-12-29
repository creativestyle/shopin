/**
 * @jest-environment node
 */
jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('next-intl/server', () => ({ getLocale: jest.fn(async () => 'en') }))
jest.mock('@/lib/navigation', () => ({
  redirect: jest.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT:${href}`)
  }),
}))
jest.mock('@/lib/bff/core/bff-fetch-server', () => ({
  createBffFetchServer: jest.fn(),
}))
const mockLogger = { warn: jest.fn() }
jest.mock('@/lib/logger', () => ({ getRequestLogger: async () => mockLogger }))
// A shop by default; one test runs with the demo on
let mockDemo: unknown = null
jest.mock('@/lib/demo.generated', () => ({
  get demo() {
    return mockDemo
  },
}))
jest.mock('@/lib/logger/logger-context', () => ({
  getCorrelationId: jest.fn(async () => 'corr-1'),
  isSyntheticRequest: jest.fn(async () => false),
  getRequestLogger: jest.fn(async () => mockLogger),
}))

import { setDegradedMarker } from '@core/logger-config/request-record'
import { cookies } from 'next/headers'
import { redirect } from '@/lib/navigation'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import { runWithRequestVariant } from '@/lib/request-context/variant'
import type { CartResponse } from '@core/contracts/cart/cart'
import {
  ensureCheckoutEntry,
  ensureCheckoutStep,
} from '../checkout-server-guard'

const PRICE = { regularPriceInCents: 1000, currency: 'EUR' }
const ADDRESS = { firstName: 'Jane', city: 'Berlin', country: 'DE' }

const BASE_CART: CartResponse = {
  id: 'cart-1',
  version: 1,
  lineItems: [],
  subtotal: PRICE,
  grandTotal: PRICE,
  currency: 'EUR',
  itemCount: 1,
  shippingInfo: undefined,
  paymentInfo: undefined,
}

const COMPLETE_CART: CartResponse = {
  ...BASE_CART,
  billingAddress: ADDRESS,
  shippingAddress: ADDRESS,
  shippingInfo: {
    shippingMethodId: 'standard',
    shippingMethodName: 'Standard',
    price: PRICE,
  },
  paymentInfo: {
    method: 'invoice',
    provider: 'mocked',
    status: 'pending',
    amount: PRICE,
  },
}

// The session cookie: `<access expiry in seconds>_<auth integration that wrote it>.<encrypted session>`
const LIVE_SESSION = `${Math.floor(Date.now() / 1000) + 3600}_mock.sealed`
const EXPIRED_SESSION = `${Math.floor(Date.now() / 1000) - 60}_mock.sealed`

const SESSION_COOKIES = [
  { name: 'cart-guest-en', value: 'c1' },
  { name: 'session', value: LIVE_SESSION },
]

const baseFetch = jest.fn()

function setCookies(list: { name: string; value: string }[]) {
  jest.mocked(cookies).mockResolvedValue({
    getAll: () => list,
  } as unknown as Awaited<ReturnType<typeof cookies>>)
}

function respondWithCart(cart: CartResponse | null) {
  baseFetch.mockResolvedValue(
    cart
      ? new Response(JSON.stringify(cart), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      : new Response(null, { status: 200 })
  )
}

describe('ensureCheckoutStep', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(createBffFetchServer).mockResolvedValue({ fetch: baseFetch })
    setCookies(SESSION_COOKIES)
  })

  it('redirects to /cart when the BFF returns no cart', async () => {
    respondWithCart(null)

    await expect(ensureCheckoutStep('shipping')).rejects.toThrow(
      'NEXT_REDIRECT:/cart'
    )
  })

  it('redirects to /cart when the cart has no items', async () => {
    respondWithCart({ ...BASE_CART, itemCount: 0 })

    await expect(ensureCheckoutStep('shipping')).rejects.toThrow(
      'NEXT_REDIRECT:/cart'
    )
  })

  it('logs and redirects to /cart when the cart fetch fails', async () => {
    baseFetch.mockResolvedValue(new Response(null, { status: 401 }))

    await expect(ensureCheckoutStep('shipping')).rejects.toThrow(
      'NEXT_REDIRECT:/cart'
    )
    expect(mockLogger.warn).toHaveBeenCalled()
  })

  it.each([
    ['503', 1, new Response(null, { status: 503 })],
    ['401', 0, new Response(null, { status: 401 })],
    ['invalid cart', 1, Response.json({ not: 'a cart' })],
  ])('redirects on: %s, marked %i time(s)', async (_, marks, response) => {
    const degraded = jest.fn()
    setDegradedMarker(degraded)
    baseFetch.mockResolvedValue(response)
    await expect(ensureCheckoutStep('shipping')).rejects.toThrow('/cart')
    expect(degraded).toHaveBeenCalledTimes(marks)
  })

  it('throws instead of redirecting to /cart when the BFF is unreachable', async () => {
    const unreachable = new BffUnreachableError(
      'http://server-bff',
      'ECONNREFUSED'
    )
    baseFetch.mockRejectedValue(unreachable)

    await expect(ensureCheckoutStep('shipping')).rejects.toBe(unreachable)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('redirects payment to shipping when billing is set but shipping is not', async () => {
    respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

    await expect(ensureCheckoutStep('payment')).rejects.toThrow(
      'NEXT_REDIRECT:/checkout/shipping'
    )
  })

  it('returns the cart on shipping when billing is set', async () => {
    const cart = { ...BASE_CART, billingAddress: ADDRESS }
    respondWithCart(cart)

    await expect(ensureCheckoutStep('shipping')).resolves.toEqual(cart)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('forwards only BFF cookies, unchanged, plus the correlation id', async () => {
    setCookies([
      { name: 'cart-guest-en', value: 'c1' },
      { name: 'session', value: LIVE_SESSION },
      // left in browsers by the token cookies before the session cookie: not the BFF's any more
      { name: 'access_token', value: 't1' },
      { name: 'refresh_token', value: 'r1' },
      { name: 'wishlist-logged-en', value: 'w1' },
      { name: 'preview_token', value: 'secret-preview' },
      { name: 'correlationId', value: 'cookie-corr' },
      { name: '_ga', value: 'GA1.1' },
    ])
    respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

    await ensureCheckoutStep('shipping')

    const headers = new Headers(baseFetch.mock.calls[0][1].headers)
    expect(headers.get('Cookie')).toBe(
      `cart-guest-en=c1; session=${LIVE_SESSION}; wishlist-logged-en=w1`
    )
    expect(headers.get('x-correlation-id')).toBe('corr-1')
  })

  it("resolves the cart with mock_none_mock_mock_mock's cart cookie and forwards it", async () => {
    setCookies([
      { name: 'cart-guest-USD-mock', value: 'c1' },
      { name: 'session', value: LIVE_SESSION },
    ])
    respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

    await expect(
      runWithRequestVariant({ integrations: 'mock_none_mock_mock_mock' }, () =>
        ensureCheckoutStep('shipping')
      )
    ).resolves.not.toBeNull()

    const headers = new Headers(baseFetch.mock.calls[0][1].headers)
    expect(headers.get('Cookie')).toBe(
      `cart-guest-USD-mock=c1; session=${LIVE_SESSION}`
    )
  })

  describe('internal secret', () => {
    const originalSecret = process.env.BFF_INTERNAL_SECRET

    afterEach(() => {
      process.env.BFF_INTERNAL_SECRET = originalSecret
    })

    it('sends the internal secret when it is set', async () => {
      process.env.BFF_INTERNAL_SECRET = 'internal-secret'
      respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

      await ensureCheckoutStep('shipping')

      const headers = new Headers(baseFetch.mock.calls[0][1].headers)
      expect(headers.get('x-bff-internal-secret')).toBe('internal-secret')
    })

    it.each([undefined, '', '   '])(
      'sends no internal secret header when the secret is %p',
      async (secret) => {
        if (secret === undefined) {
          delete process.env.BFF_INTERNAL_SECRET
        } else {
          process.env.BFF_INTERNAL_SECRET = secret
        }
        respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

        await ensureCheckoutStep('shipping')

        const headers = new Headers(baseFetch.mock.calls[0][1].headers)
        expect(headers.has('x-bff-internal-secret')).toBe(false)
      }
    )
  })

  describe('synthetic-traffic marker', () => {
    const isSyntheticRequest = jest.requireMock('@/lib/logger/logger-context')
      .isSyntheticRequest as jest.Mock

    it.each([
      [true, '1'],
      [false, null],
    ])(
      'a request marked %p sends the marker %p on to the BFF',
      async (marked, expected) => {
        isSyntheticRequest.mockResolvedValueOnce(marked)
        respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

        await ensureCheckoutStep('shipping')

        const headers = new Headers(baseFetch.mock.calls[0][1].headers)
        expect(headers.get('x-synthetic-traffic')).toBe(expected)
      }
    )
  })

  it.each([
    ['no cart id cookie', [{ name: 'session', value: LIVE_SESSION }]],
    ['no session cookie', [{ name: 'cart-guest-en', value: 'c1' }]],
    [
      'a session whose access token expired',
      [
        { name: 'cart-guest-en', value: 'c1' },
        { name: 'session', value: EXPIRED_SESSION },
      ],
    ],
  ])(
    'skips the server check and defers to the client guard with %s',
    async (_, list) => {
      setCookies(list)

      await expect(ensureCheckoutStep('payment')).resolves.toBeNull()
      expect(baseFetch).not.toHaveBeenCalled()
      expect(redirect).not.toHaveBeenCalled()
    }
  )

  it("defers to the client guard with only another auth integration's access token", async () => {
    // demo: the visitor switched to acme's sign-in; the live token in the cookie is the mock's
    mockDemo = { defaultSelection: 'mock_none_mock_mock_mock' }
    try {
      await expect(
        runWithRequestVariant(
          { integrations: 'acme_none_mock_mock_acme' },
          () => ensureCheckoutStep('payment')
        )
      ).resolves.toBeNull()
      expect(baseFetch).not.toHaveBeenCalled()
    } finally {
      mockDemo = null
    }
  })
})

describe('ensureCheckoutEntry', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(createBffFetchServer).mockResolvedValue({ fetch: baseFetch })
    setCookies(SESSION_COOKIES)
  })

  it('stays on /checkout while billing is incomplete', async () => {
    respondWithCart(BASE_CART)

    await expect(ensureCheckoutEntry()).resolves.toEqual(BASE_CART)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('goes to the first incomplete step once billing is done', async () => {
    respondWithCart({ ...BASE_CART, billingAddress: ADDRESS })

    await expect(ensureCheckoutEntry()).rejects.toThrow(
      'NEXT_REDIRECT:/checkout/shipping'
    )
  })

  it('goes to review when every step is complete', async () => {
    respondWithCart(COMPLETE_CART)

    await expect(ensureCheckoutEntry()).rejects.toThrow(
      'NEXT_REDIRECT:/checkout/review'
    )
  })
})
