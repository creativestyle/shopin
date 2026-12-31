import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_PARALLEL_CALLS } from '@config/constants'
import { CommercetoolsStores } from '../config/stores'
import { CartService } from '../services/cart.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import { fakeStoresAnswering } from './fake-stores'
import { fakeTailoredSlugs, tailoring } from './fake-tailoring'

const settle = () => new Promise((resolve) => setImmediate(resolve))
const language = { getCurrentLanguage: () => 'de-DE' as const }

/** A store that sells one product selection, so each product's assortment is read */
const storesWithSelection = () =>
  fakeStoresAnswering({
    id: 'store-id',
    productSelections: [
      {
        productSelection: { id: 'sel', obj: { mode: 'Individual' } },
        active: true,
      },
    ],
  })

const product = (id: string) => ({
  id,
  createdAt: '2026-01-01T00:00:00.000Z',
  name: { 'de-DE': id },
  slug: { 'de-DE': id },
  masterVariant: {
    id: 1,
    sku: `SKU-${id}`,
    price: {
      id: `price-${id}`,
      value: {
        type: 'centPrecision',
        currencyCode: 'EUR',
        centAmount: 1000,
        fractionDigits: 2,
      },
    },
  },
  variants: [],
})

/** Calls that stay in flight until let go, by name, and the most there were at once */
function heldCalls() {
  const waiting: { name: string; answer: () => void }[] = []
  let most = 0
  return {
    most: () => most,
    inFlight: () => waiting.map(({ name }) => name).sort(),
    hold: <T>(name: string, body: T) =>
      new Promise<{ body: T }>((resolve) => {
        waiting.push({ name, answer: () => resolve({ body }) })
        most = Math.max(most, waiting.length)
      }),
    finish: async () => {
      await settle()
      while (waiting.length > 0) {
        waiting.shift()!.answer()
        await settle()
      }
    },
  }
}

/** The product service over these products; what it reads per product is held, `tailoredSlug` opens the first one */
function createProductService(ids: string[], tailoredSlug?: string) {
  const calls = heldCalls()
  const client = {
    productProjections: () => ({
      get: ({ queryArgs }: { queryArgs: { where: string } }) => ({
        execute: async () => ({
          body: {
            results: ids
              .filter((id) => queryArgs.where.includes(`"${id}"`))
              .map(product),
          },
        }),
      }),
    }),
    inStoreKeyWithStoreKeyValue: () => ({
      productTailoring: () => ({
        get: ({ queryArgs }: { queryArgs: { where: string } }) => {
          const tailorings = tailoredSlug
            ? [
                tailoring('tailoring-1', ids[0]!, {
                  slug: { 'de-DE': tailoredSlug },
                }),
              ]
            : []
          return {
            execute: () =>
              queryArgs.where.includes('product(')
                ? calls.hold('tailoring', { results: tailorings })
                : Promise.resolve({ body: { results: tailorings } }),
          }
        },
      }),
      productProjections: () => ({
        withId: () => ({
          head: () => ({ execute: () => calls.hold('in store', undefined) }),
        }),
      }),
      productSelectionAssignments: () => ({
        get: () => ({
          execute: () => calls.hold('assignments', { results: [] }),
        }),
      }),
    }),
  }
  const service = new ProductService(
    client as never,
    language,
    storesWithSelection(),
    fakeTailoredSlugs(client)
  )
  return { service, calls }
}

describe('commercetools calls of one page', () => {
  for (const [slug, tailoredSlug] of [
    ['prod-1', undefined],
    ['mein-hemd', 'mein-hemd'],
  ] as const) {
    it(`reads a product's tailoring and assortment at the same time (${tailoredSlug ? 'tailored' : 'original'} slug)`, async () => {
      const { service, calls } = createProductService(['prod-1'], tailoredSlug)

      const page = service.getProduct(slug)
      await settle()
      const together = calls.inFlight()
      await calls.finish()

      assert.deepEqual(together, ['assignments', 'in store', 'tailoring'])
      assert.equal((await page).product.id, 'prod-1')
      assert.equal(calls.most(), 3)
    })
  }

  it('reads the store and the filterable attributes of a search page at the same time', async () => {
    const calls = heldCalls()
    const stores = new CommercetoolsStores(
      { storeKeys: { 'de-DE': 'eu-store', 'en-US': 'us-store' } },
      { get: () => undefined } as never,
      {
        getClient: () => ({
          stores: () => ({
            withKey: () => ({
              get: () => ({ execute: () => calls.hold('store', {}) }),
            }),
          }),
        }),
      } as never
    )
    const service = new ProductSearchService(
      {} as never,
      language,
      {
        getFilterableAttributes: () =>
          calls.hold('attributes', []).then(({ body }) => body),
      } as never,
      stores
    )

    // The search itself has tests of its own: it fails here, after the two reads
    const page = service
      .searchProducts({ query: 'hemd', faceted: true })
      .catch(() => undefined)
    await settle()
    const together = calls.inFlight()
    await calls.finish()
    await page

    assert.deepEqual(together, ['attributes', 'store'])
  })

  it('reads no filterable attributes for search suggestions', async () => {
    let read = false
    const service = new ProductSearchService(
      {} as never,
      language,
      {
        getFilterableAttributes: async () => {
          read = true
          return []
        },
      } as never,
      storesWithSelection()
    )

    await service.searchProducts({ query: 'hemd' }).catch(() => undefined)

    assert.equal(read, false)
  })
})

describe('commercetools calls over the products of an order', () => {
  it('never has more in flight than the cap, counting the two calls of each product', async () => {
    const ids = Array.from(
      { length: MAX_PARALLEL_CALLS * 2 },
      (_, i) => `prod-${i}`
    )
    const { service, calls } = createProductService(ids)

    const statuses = service.getSaleStatus(
      ids.map((productId) => ({ productId }))
    )
    await calls.finish()

    assert.deepEqual(
      await statuses,
      ids.map(() => ({ sold: true }))
    )
    assert.equal(calls.most(), MAX_PARALLEL_CALLS)
  })
})

describe('commercetools calls over the lines and addresses of a cart', () => {
  /** One answer for every call: a cart, a product, a shipping method and an assortment, as each caller reads it */
  const body = {
    ...product('p'),
    version: 1,
    shippingMode: 'Multiple',
    totalPrice: { centAmount: 0, currencyCode: 'EUR', fractionDigits: 2 },
    results: [{ id: 'm', productSelection: { id: 'sel' } }],
  }
  const many = Array.from({ length: MAX_PARALLEL_CALLS * 2 }, (_, i) => `${i}`)
  const lines = many.map((productId) => ({ productId, quantity: 1 }))
  const split = many.map((key) => ({
    key,
    address: { country: 'DE' },
    lines: [],
  })) as never

  for (const [name, most, send] of [
    // three calls a line, so six lines at once
    ['reorder lines', 18, (s: CartService) => s.addLineItems('c', lines)],
    ['addresses', 20, (s: CartService) => s.setShippingSplit('c', split)],
  ] as const) {
    it(`never has more in flight than the cap: ${name}`, async () => {
      const calls = heldCalls()
      const execute = () => calls.hold('call', body)
      const client: unknown = new Proxy(() => client, {
        get: (_, key) =>
          key === 'then' ? undefined : key === 'execute' ? execute : client,
      })
      const service = new CartService(
        { getClient: async () => client } as never,
        { getClient: () => client } as never,
        language,
        storesWithSelection()
      )

      const written = send(service)
      await calls.finish()

      assert.equal((await written).id, 'p')
      assert.equal(calls.most(), most)
    })
  }
})
