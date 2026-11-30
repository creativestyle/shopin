/**
 * The contract harness (contract-run.mjs) the recorder and the replay share, against a fake platform answering over
 * `fetch`: it must hold the port as the BFF holds it. The stores are read before a case runs (the BFF reads them at
 * boot) with the server client every port of the case then shares (its token kept, as the BFF's), so a case that breaks
 * `fetch` breaks only its own API calls; and a guest gets an anonymous session before a cart is created (the BFF's
 * ensureSession), so the shopper's `me()` calls carry that token, not none.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { contractCases } from './contract-run.mjs'
import { fakeOAuthFetch } from '@integrations/commercetools-core/testing'

const OPTIONS = {
  projectKey: 'proj',
  clientId: 'id',
  clientSecret: 'secret',
  apiUrl: 'https://api.fake.invalid',
  authUrl: 'https://auth.fake.invalid',
  linkCustomers: '',
}
const STORE_KEYS = { 'en-US': 'store-en-US' }

/** The product the cart case puts into a cart. */
const SHIRT = {
  id: 'ct-product-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  name: { 'en-US': 'Shirt' },
  slug: { 'en-US': 'shirt' },
  masterVariant: {
    id: 1,
    prices: [
      {
        id: 'price-1',
        value: {
          type: 'centPrecision',
          centAmount: 4900,
          currencyCode: 'USD',
          fractionDigits: 2,
        },
      },
    ],
  },
}

/**
 * The platform: tokens (server and anonymous), the store, the project, no categories, the product `shirt`, and a 401
 * for any other call (a `me()` call among them).
 */
function platform(requests) {
  return fakeOAuthFetch(requests, (url) => {
    if (url.endsWith('/oauth/proj/anonymous/token')) {
      return {
        status: 200,
        body: {
          access_token: 'anon-token',
          refresh_token: 'r',
          expires_in: 3600,
        },
      }
    }
    if (url.endsWith('/oauth/token')) {
      return {
        status: 200,
        body: { access_token: 'server-token', expires_in: 3600, scope: '' },
      }
    }
    if (url.includes('/stores/key=store-en-US')) {
      return {
        status: 200,
        body: { key: 'store-en-US', distributionChannels: [] },
      }
    }
    // answered, so no 401 makes the server client renew its token
    if (url.includes('/categories')) {
      return { status: 200, body: { results: [], total: 0, count: 0 } }
    }
    // the project itself (store config reads its countries, currencies and languages)
    if (url.endsWith('/proj')) {
      return {
        status: 200,
        body: {
          key: 'proj',
          countries: ['US'],
          currencies: ['USD'],
          languages: ['en-US'],
        },
      }
    }
    if (url.includes('/product-projections')) {
      return {
        status: 200,
        body: { results: [SHIRT], total: 1, offset: 0, limit: 1 },
      }
    }
    return { status: 401, body: { statusCode: 401, message: 'invalid_token' } }
  })
}

const named = (part) =>
  contractCases(
    OPTIONS,
    { product: { slug: 'shirt' }, cart: true },
    STORE_KEYS
  ).find((c) => c.name.includes(part))

async function withFetch(fetch, run) {
  const real = globalThis.fetch
  globalThis.fetch = fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = real
  }
}

describe('commercetools contract harness: the port as the BFF holds it', () => {
  it('the 5xx case breaks fetch after the stores were read, so it judges the product call, not the start-up read', async () => {
    const requests = []
    const c = named('a platform that is down or answers 5xx')
    const error = await withFetch(platform(requests), () =>
      c.run().then(
        () => undefined,
        (e) => e
      )
    )
    assert.ok(
      requests.some((r) => r.url.includes('/stores/key=store-en-US')),
      'the stores were not read before the case'
    )
    assert.doesNotMatch(
      String(error?.message ?? ''),
      /Store "store-en-US" cannot be read/,
      'the case judged the start-up store read, not the product call'
    )
  })

  it('the 5xx case passes for commercetools in the harness', async () => {
    const c = named('a platform that is down or answers 5xx')
    await withFetch(platform([]), () => c.run())
  })

  it('the ports of a case share the server client of the start-up read: one server token, as the BFF keeps it', async () => {
    const requests = []
    const c = named('navigation and store config parse')
    // the case may fail on the fake store's settings: only its calls are judged here
    await withFetch(platform(requests), () => c.run().catch(() => undefined))
    assert.ok(
      requests.some((r) => r.url.includes('/categories')),
      'the case made no server-client call'
    )
    assert.equal(
      requests.filter((r) => r.url.endsWith('/oauth/token')).length,
      1,
      'the case requested its own server token'
    )
  })

  it("a guest's new cart is created with the guest's anonymous token, as after the BFF's ensureSession", async () => {
    const requests = []
    const c = named('a new cart is empty')
    // the fake answers no `me()` cart: the case fails after the create call, which is what is judged here
    await withFetch(platform(requests), () => c.run().catch(() => undefined))
    const anonymous = requests.filter((r) =>
      r.url.endsWith('/oauth/proj/anonymous/token')
    )
    assert.equal(anonymous.length, 1, 'no guest session was created')
    const create = requests.find(
      (r) => r.method === 'POST' && r.url.endsWith('/proj/me/carts')
    )
    assert.ok(create, 'no cart was created')
    assert.equal(create.authorization, 'Bearer anon-token')
  })
})
