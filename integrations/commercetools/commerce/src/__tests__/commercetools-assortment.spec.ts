import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { BadRequestException, Logger, NotFoundException } from '@nestjs/common'
import { LineItemNotSoldError } from '@core/contracts/cart/cart'
import type { ConfigService } from '@nestjs/config'
import {
  classifyCommercetoolsError,
  ServerClientService,
} from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { TailoredSlugs } from '../config/tailored-slugs'
import { CartService } from '../services/cart.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import {
  assortmentWorld,
  FAKE_ENV,
  fakeCommercetools,
  type FakeSelection,
  type FakeStore,
} from './support/fake-commercetools'

const inclusion: FakeSelection = {
  id: 'sel-in',
  mode: 'Individual',
  assignments: [
    {
      productId: 'prod-1',
      variantSelection: { type: 'includeOnly', skus: ['SKU-1-S', 'SKU-1-M'] },
    },
    { productId: 'prod-2' },
  ],
}

const exclusion: FakeSelection = {
  id: 'sel-ex',
  mode: 'IndividualExclusion',
  assignments: [
    { productId: 'prod-2' },
    { productId: 'prod-1', variantExclusion: { skus: ['SKU-1-L'] } },
  ],
}

const store = (...selections: FakeStore['selections']): FakeStore => ({
  id: 'store-id',
  key: 'us-store',
  selections,
})

const SLUGS = { 'prod-1': 'shirt-1', 'prod-2': 'shirt-2', 'prod-3': 'shirt-3' }
const PRODUCTS = Object.keys(SLUGS) as (keyof typeof SLUGS)[]

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** The catalog and cart services over the real client, which answers from a fake project with this store */
function shop(fakeStore: FakeStore) {
  const fake = fakeCommercetools(assortmentWorld(fakeStore))
  // the client takes the global fetch when it is built
  globalThis.fetch = fake.fetch
  const config = {
    get: (key: string) => FAKE_ENV[key],
    getOrThrow: (key: string) => FAKE_ENV[key],
  } as ConfigService
  const server = new ServerClientService(config)
  const client = server.getClient()
  const language = { getCurrentLanguage: () => 'en-US' as const }
  const noAttributes = { getFilterableAttributes: async () => [] }
  const stores = new CommercetoolsStores(
    { storeKeys: { 'en-US': fakeStore.key, 'de-DE': fakeStore.key } },
    config,
    server
  )
  return {
    fake,
    product: new ProductService(
      client,
      language,
      stores,
      new TailoredSlugs(server)
    ),
    search: new ProductSearchService(
      client,
      language,
      noAttributes as never,
      stores
    ),
    collection: new ProductCollectionService(
      client,
      language,
      noAttributes as never,
      stores
    ),
    cart: new CartService(
      { getClient: async () => client } as never,
      server,
      language,
      stores
    ),
  }
}
type Shop = ReturnType<typeof shop>

/** What the shopper sees of the store's assortment: listing, search, suggestions, and which product pages open */
async function shown({ product, collection, search }: Shop) {
  const ids = (products: { id: string }[]) => products.map((p) => p.id)
  const opens = async (id: keyof typeof SLUGS) =>
    product.getProduct(SLUGS[id]).then(
      () => true,
      (err: unknown) => {
        if (err instanceof NotFoundException) {
          return false
        }
        throw err
      }
    )
  const pages = await Promise.all(PRODUCTS.map(opens))
  return {
    listing: ids((await collection.getProductCollection('shirts')).productList),
    search: ids(
      (await search.searchProducts({ query: '', faceted: true })).products
    ),
    suggest: ids((await search.searchProducts({ query: '' })).products),
    pages: PRODUCTS.filter((_, i) => pages[i]),
  }
}

const everywhere = (ids: string[]) => ({
  listing: ids,
  search: ids,
  suggest: ids,
  pages: ids,
})

const variantIds = async (
  { product }: Shop,
  id: keyof typeof SLUGS,
  variantId?: string
) => {
  const found = await product.getProduct(SLUGS[id], variantId)
  return {
    shown: found.product.variants?.map((v) => v.id),
    selected: found.product.variantId,
  }
}

/** The variant of each line the services asked the fake to add */
const addedVariants = ({ fake }: Shop) =>
  fake.requests
    // carts are the Store's: the path without it
    .map((r) => ({ ...r, path: r.path.replace(/^\/in-store\/key=[^/]+/, '') }))
    .filter((r) => r.method === 'POST' && /^\/(me\/)?carts\/./.test(r.path))
    .map(
      (r) =>
        (r.body as { actions: { variantId?: number }[] }).actions[0]?.variantId
    )

/** addToCart on a new cart: refused as not sold, or the variant the line was added with */
async function addToCart(shop: Shop, productId: string, variantId?: string) {
  const { id } = await shop.cart.createCart()
  const before = addedVariants(shop).length
  const error = await shop.cart.addToCart(id, productId, variantId, 1).then(
    () => undefined,
    (err: unknown) => err
  )
  if (error instanceof LineItemNotSoldError) {
    assert.ok(error.cause instanceof BadRequestException, 'the store refusal')
    assert.equal(addedVariants(shop).length, before, 'nothing was added')
    return { refused: NOT_SOLD }
  }
  if (error) {
    throw error
  }
  assert.equal(addedVariants(shop).length, before + 1, 'one line was added')
  return { added: addedVariants(shop).at(-1) }
}

const NOT_SOLD = 'not sold'

const searchQueries = ({ fake }: Shop) =>
  fake.requests
    .filter((r) => r.path === '/products/search')
    .map((r) => (r.body as { query: { and?: unknown[] } }).query)

describe('a store with an active inclusion selection', () => {
  it('lists, finds, suggests and opens only the products of the selection', async () => {
    assert.deepEqual(
      await shown(shop(store({ selection: inclusion, active: true }))),
      everywhere(['prod-1', 'prod-2'])
    )
  })

  it("asks Product Search for the store's products by its id", async () => {
    const fake = shop(store({ selection: inclusion, active: true }))

    await shown(fake)

    assert.ok(searchQueries(fake).length > 0)
    for (const query of searchQueries(fake)) {
      assert.ok(
        (query.and ?? []).some((part) =>
          isDeepStrictEqual(part, {
            exact: { field: 'stores', value: 'store-id' },
          })
        )
      )
    }
  })

  it('answers 404 for the page of a product outside the selection', async () => {
    const { product } = shop(store({ selection: inclusion, active: true }))

    await assert.rejects(product.getProduct('shirt-3'), NotFoundException)
  })

  it('shows only the variants the selection includes, and opens on the first of them for another', async () => {
    const fake = shop(store({ selection: inclusion, active: true }))

    assert.deepEqual(await variantIds(fake, 'prod-1', '3'), {
      shown: ['1', '2'],
      selected: '1',
    })
  })

  it('refuses to add a product outside the selection to the cart as not sold, before commercetools is asked', async () => {
    const fake = shop(store({ selection: inclusion, active: true }))

    assert.deepEqual(await addToCart(fake, 'prod-3'), { refused: NOT_SOLD })
  })

  it('refuses to add a variant the selection does not include as not sold', async () => {
    const fake = shop(store({ selection: inclusion, active: true }))

    assert.deepEqual(await addToCart(fake, 'prod-1', '3'), {
      refused: NOT_SOLD,
    })
  })

  it('adds a product and variant of the selection', async () => {
    const fake = shop(store({ selection: inclusion, active: true }))

    assert.deepEqual(await addToCart(fake, 'prod-1', '2'), { added: 2 })
  })

  it('shows all but the excluded variants of an includeAllExcept selection', async () => {
    const allExceptSmall: FakeSelection = {
      ...inclusion,
      assignments: [
        {
          productId: 'prod-1',
          variantSelection: { type: 'includeAllExcept', skus: ['SKU-1-S'] },
        },
      ],
    }
    const fake = shop(store({ selection: allExceptSmall, active: true }))

    assert.deepEqual(await variantIds(fake, 'prod-1'), {
      shown: ['2', '3'],
      selected: '2',
    })
    assert.deepEqual(await addToCart(fake, 'prod-1', '1'), {
      refused: NOT_SOLD,
    })
  })

  it('adds the first offered variant when none is given and the master is not offered, as from a listing card', async () => {
    const fake = shop(
      store({
        selection: {
          ...inclusion,
          assignments: [
            {
              productId: 'prod-1',
              variantSelection: {
                type: 'includeOnly',
                skus: ['SKU-1-M', 'SKU-1-L'],
              },
            },
          ],
        },
        active: true,
      })
    )

    assert.deepEqual(await addToCart(fake, 'prod-1'), { added: 2 })
  })
})

describe("an order line's sale status in a store with selections", () => {
  it('is not sold for a product outside an active inclusion selection', async () => {
    const { product } = shop(store({ selection: inclusion, active: true }))

    assert.deepEqual(
      await product.getSaleStatus([
        { productId: 'prod-3' },
        { productId: 'prod-2' },
      ]),
      [{ sold: false }, { sold: true }]
    )
  })

  it('is not sold for a variant an active exclusion selection excludes', async () => {
    const { product } = shop(store({ selection: exclusion, active: true }))

    assert.deepEqual(
      await product.getSaleStatus([
        { productId: 'prod-1', variantId: '3' },
        { productId: 'prod-1', variantId: '2' },
        { productId: 'prod-1', sku: 'SKU-1-L' },
      ]),
      [{ sold: false }, { sold: true }, { sold: false }]
    )
  })
})

describe('the assortment rules', () => {
  it('a store without selections shows the whole catalog, with no store criterion in the search', async () => {
    const fake = shop(store())

    assert.deepEqual(
      await shown(fake),
      everywhere(['prod-1', 'prod-2', 'prod-3'])
    )
    assert.ok(!JSON.stringify(searchQueries(fake)).includes('stores'))
    assert.deepEqual(await addToCart(fake, 'prod-3'), { added: undefined })
  })

  it('an active exclusion selection hides its products and excluded variants', async () => {
    const fake = shop(store({ selection: exclusion, active: true }))

    assert.deepEqual(await shown(fake), everywhere(['prod-1', 'prod-3']))
    assert.deepEqual((await variantIds(fake, 'prod-1')).shown, ['1', '2'])
    assert.deepEqual(await addToCart(fake, 'prod-2'), { refused: NOT_SOLD })
    assert.deepEqual(await addToCart(fake, 'prod-1', '3'), {
      refused: NOT_SOLD,
    })
  })

  it('a store whose inclusion selections are all inactive shows no products', async () => {
    const fake = shop(
      store(
        { selection: inclusion, active: false },
        { selection: exclusion, active: false }
      )
    )

    assert.deepEqual(await shown(fake), everywhere([]))
    assert.deepEqual(await addToCart(fake, 'prod-1'), { refused: NOT_SOLD })
  })

  it('a store whose exclusion selections are all inactive shows the whole catalog', async () => {
    const fake = shop(store({ selection: exclusion, active: false }))

    assert.deepEqual(
      await shown(fake),
      everywhere(['prod-1', 'prod-2', 'prod-3'])
    )
    assert.ok(!JSON.stringify(searchQueries(fake)).includes('stores'))
    assert.deepEqual(await addToCart(fake, 'prod-2'), { added: undefined })
  })

  it('only active selections count when one is active', async () => {
    assert.deepEqual(
      await shown(
        shop(
          store(
            { selection: inclusion, active: false },
            { selection: exclusion, active: true }
          )
        )
      ),
      everywhere(['prod-1', 'prod-3'])
    )
  })

  it('exclusion wins over inclusion when both are active', async () => {
    assert.deepEqual(
      await shown(
        shop(
          store(
            { selection: inclusion, active: true },
            { selection: exclusion, active: true }
          )
        )
      ),
      everywhere(['prod-1'])
    )
  })
})

describe('a store whose read fails before it was ever read', () => {
  afterEach(() => mock.restoreAll())

  /** Each read page's rejection, over a store whose read answers `status` */
  async function readPages(status: 404 | 500) {
    mock.method(Logger.prototype, 'warn', () => {})
    const { product, collection, search } = shop({
      ...store({ selection: inclusion, active: true }),
      failsWith: status,
    })
    const rejection = (page: Promise<unknown>) =>
      page.then(
        () => assert.fail('the page was served'),
        (error: unknown) => error
      )
    return Promise.all([
      rejection(collection.getProductCollection('shirts')),
      rejection(search.searchProducts({ query: '', faceted: true })),
      rejection(search.searchProducts({ query: '' })),
      rejection(product.getProduct('shirt-3')),
    ])
  }

  it('fails listing, search, suggestions and the product page with a 502 when commercetools fails', async () => {
    for (const error of await readPages(500)) {
      assert.ok(!(error instanceof NotFoundException))
      assert.equal(classifyCommercetoolsError(error), 'bad-gateway')
    }
  })

  it('fails them with a 500 naming the store when the store does not exist, never a 404', async () => {
    for (const error of await readPages(404)) {
      assert.ok(!(error instanceof NotFoundException))
      assert.equal(classifyCommercetoolsError(error), undefined)
      assert.equal(
        (error as Error).message,
        'commercetools Store "us-store" for "en-US" could not be read'
      )
    }
  })
})
