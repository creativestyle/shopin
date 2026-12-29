import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import { calledWith } from '@core/contracts/testing/mock-calls'
import { classifyCommercetoolsError } from '@integrations/commercetools-core'
import { resolveStoreKeys } from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { ProductService } from '../services/product.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { CartService } from '../services/cart.service'
import { descriptor } from '../descriptor'
import { fakeStores } from './fake-stores'
import { fakeTailoredSlugs, tailoringApi } from './fake-tailoring'

describe('store keys', () => {
  it('are read by the provider from COMMERCETOOLS_STORE_KEYS when the shop config gives none', () => {
    const config = {
      get: (name: string) =>
        name === 'COMMERCETOOLS_STORE_KEYS'
          ? 'en-US:env-us,de-DE:env-eu'
          : undefined,
    }
    assert.equal(
      new CommercetoolsStores({}, config as never, {} as never).storeKey(
        'de-DE'
      ),
      'env-eu'
    )
  })

  it("come from the demo's storeKeys, which `npm run use demo` writes into the shop config", () => {
    assert.deepEqual(resolveStoreKeys(descriptor.demo?.storeKeys, undefined), {
      'en-US': 'us-store',
      'de-DE': 'eu-store',
    })
  })

  it('are required: with neither storeKeys nor COMMERCETOOLS_STORE_KEYS the BFF stops, naming both', () => {
    assert.throws(() => resolveStoreKeys(undefined, undefined), {
      message:
        "No commercetools Store for language \"en-US\": set storeKeys in the shop config's commerce options, e.g. { 'en-US': 'us-store' }, or COMMERCETOOLS_STORE_KEYS, e.g. en-US:us-store,de-DE:eu-store.",
    })
  })

  it('come from COMMERCETOOLS_STORE_KEYS when the shop config gives no storeKeys, an empty pair skipped', () => {
    assert.deepEqual(
      resolveStoreKeys(undefined, ' en-US:env-us , de-DE:env-eu ,'),
      { 'en-US': 'env-us', 'de-DE': 'env-eu' }
    )
  })

  it('take storeKeys over COMMERCETOOLS_STORE_KEYS per language; the variable fills the rest', () => {
    assert.deepEqual(
      resolveStoreKeys({ 'en-US': 'shop-us' }, 'en-US:env-us,de-DE:env-eu'),
      { 'en-US': 'shop-us', 'de-DE': 'env-eu' }
    )
  })

  for (const pair of ['en-US=us-store', 'en-US:a:b', ':us-store', 'en-US:']) {
    it(`refuse a COMMERCETOOLS_STORE_KEYS pair that is not language:storeKey (${pair}), naming it`, () => {
      assert.throws(
        () => resolveStoreKeys(undefined, `de-DE:eu-store,${pair}`),
        {
          message: `COMMERCETOOLS_STORE_KEYS: "${pair}" is not language:storeKey, e.g. en-US:us-store.`,
        }
      )
    })
  }

  it('refuse a language given twice in COMMERCETOOLS_STORE_KEYS, naming it', () => {
    assert.throws(
      () =>
        resolveStoreKeys(
          undefined,
          'en-US:us-store,de-DE:eu-store,en-US:other'
        ),
      { message: 'COMMERCETOOLS_STORE_KEYS: "en-US" is given twice.' }
    )
  })

  it('refuse a language the shop does not have in COMMERCETOOLS_STORE_KEYS, naming the variable', () => {
    assert.throws(
      () => resolveStoreKeys({ 'en-US': 'a', 'de-DE': 'b' }, 'en-GB:x'),
      {
        message:
          'Unknown language "en-GB" in COMMERCETOOLS_STORE_KEYS. Languages: en-US, de-DE.',
      }
    )
  })

  it('come from the storeKeys option, one per language', () => {
    assert.deepEqual(
      resolveStoreKeys({ 'en-US': 'shop-us', 'de-DE': 'shop-eu' }, undefined),
      { 'en-US': 'shop-us', 'de-DE': 'shop-eu' }
    )
  })

  it('refuse a storeKeys that is not { language: storeKey }, naming where it is set', () => {
    assert.throws(() => resolveStoreKeys({ 'en-US': 42 }, undefined), {
      message:
        /storeKeys in the shop config's commerce options must be \{ language: storeKey \}/,
    })
  })

  it('refuse a language the shop does not have, naming storeKeys', () => {
    assert.throws(() => resolveStoreKeys({ 'en-GB': 'x' }, undefined), {
      message:
        'Unknown language "en-GB" in storeKeys. Languages: en-US, de-DE.',
    })
  })
})

const notFound = (code: string) =>
  Object.assign(new Error('URI not found'), {
    statusCode: 404,
    body: { errors: [{ code }] },
  })

const STORE_KEYS = { 'en-US': 'us-store', 'de-DE': 'eu-store' }

/** A store client whose reads answer `answers` in order: a body, or an error to reject with */
function fakeStoreClient(...answers: (object | Error)[]) {
  const get = () => {
    const answer = answers.shift()
    return {
      execute: () =>
        answer instanceof Error
          ? Promise.reject(answer)
          : Promise.resolve({ body: answer }),
    }
  }
  const withKey = mock.fn<(key: { key: string }) => unknown>(() => ({ get }))
  const client = { stores: () => ({ withKey }) }
  const stores = new CommercetoolsStores(
    { storeKeys: STORE_KEYS },
    { get: () => undefined } as never,
    { getClient: () => client } as never
  )
  return { stores, withKey }
}

const channel = (id: string) => ({ typeId: 'channel', id })
const priceChannel = async (stores: CommercetoolsStores) =>
  (await stores.priceSelection('de-DE')).priceChannel
const silenceWarnings = () => mock.method(Logger.prototype, 'warn', () => {})

describe('the price channel', () => {
  afterEach(() => {
    mock.restoreAll()
    mock.timers.reset()
  })

  it("is the distribution channel of the language's store", async () => {
    const { stores, withKey } = fakeStoreClient({
      distributionChannels: [channel('eu-channel')],
    })

    assert.equal(await priceChannel(stores), 'eu-channel')
    assert.ok(calledWith(withKey, { key: 'eu-store' }))
  })

  it('is none when the store has no distribution channel', async () => {
    const { stores } = fakeStoreClient({ distributionChannels: [] })

    assert.equal(await priceChannel(stores), undefined)
  })

  it('is the first of several, and says which', async () => {
    const log = mock.method(Logger.prototype, 'log', () => {})
    const { stores } = fakeStoreClient({
      distributionChannels: [channel('first'), channel('second')],
    })

    assert.equal(await priceChannel(stores), 'first')
    assert.ok(
      calledWith(
        log,
        'commercetools Store "eu-store" has 2 distribution channels; prices use the first, "first".'
      )
    )
  })

  it('reads the store once', async () => {
    const { stores, withKey } = fakeStoreClient(
      { distributionChannels: [channel('eu-channel')] },
      { distributionChannels: [channel('other')] }
    )

    await priceChannel(stores)
    assert.equal(await priceChannel(stores), 'eu-channel')
    assert.equal(withKey.mock.callCount(), 1)
  })

  it('is read again once five minutes have passed, so a Merchant Center change shows', async () => {
    mock.timers.enable({ apis: ['Date'] })
    const { stores, withKey } = fakeStoreClient(
      { distributionChannels: [channel('old')] },
      { distributionChannels: [channel('new')] }
    )

    await priceChannel(stores)
    mock.timers.tick(5 * 60_000 - 1)
    assert.equal(await priceChannel(stores), 'old')
    assert.equal(withKey.mock.callCount(), 1)

    mock.timers.tick(1)
    assert.equal(await priceChannel(stores), 'new')
    assert.equal(withKey.mock.callCount(), 2)
  })

  it('stays the earlier store when a read after five minutes fails, which is logged and tried again on the next request', async () => {
    const warn = silenceWarnings()
    mock.timers.enable({ apis: ['Date'] })
    const { stores, withKey } = fakeStoreClient(
      { distributionChannels: [channel('old')] },
      new Error('down'),
      { distributionChannels: [channel('new')] }
    )

    await priceChannel(stores)
    mock.timers.tick(5 * 60_000)
    assert.equal(await priceChannel(stores), 'old')
    assert.equal(await priceChannel(stores), 'new')
    assert.equal(warn.mock.callCount(), 1)
    assert.equal(withKey.mock.callCount(), 3)
  })

  /** A write's price selection once a read after five minutes fails with `failure` */
  async function writeAfterFailedRefresh(failure: Error) {
    silenceWarnings()
    mock.timers.enable({ apis: ['Date'] })
    const { stores } = fakeStoreClient(
      { distributionChannels: [channel('old')] },
      failure
    )
    await priceChannel(stores)
    mock.timers.tick(5 * 60_000)
    return stores.priceSelection('de-DE', { required: true })
  }

  it('stays the earlier one for a write when a read after five minutes fails', async () => {
    assert.partialDeepStrictEqual(
      await writeAfterFailedRefresh(new Error('down')),
      { priceChannel: 'old' }
    )
  })

  it('is refused for a write once the store no longer exists, though it was read before', async () => {
    await assert.rejects(
      writeAfterFailedRefresh(notFound('ResourceNotFound')),
      {
        message: 'commercetools Store "eu-store" for "de-DE" could not be read',
      }
    )
  })

  it('is forgotten once the store no longer exists, so a later failure does not bring it back', async () => {
    silenceWarnings()
    mock.timers.enable({ apis: ['Date'] })
    const down = new Error('down')
    const { stores } = fakeStoreClient(
      { distributionChannels: [channel('old')] },
      notFound('ResourceNotFound'),
      down,
      down
    )
    assert.equal(await priceChannel(stores), 'old')
    mock.timers.tick(5 * 60_000)
    assert.equal(await priceChannel(stores), undefined)
    assert.equal(await priceChannel(stores), undefined)
    await assert.rejects(
      stores.priceSelection('de-DE', { required: true }),
      (error) => error === down
    )
  })

  it('is none when the store read fails, and the next request reads it again', async () => {
    // What the kit's markDegraded calls while metrics are on
    const degraded = mock.fn()
    Object.assign(globalThis, { [Symbol.for('shopin.markDegraded')]: degraded })
    const warn = silenceWarnings()
    const { stores } = fakeStoreClient(new Error('down'), {
      distributionChannels: [channel('eu-channel')],
    })

    assert.equal(await priceChannel(stores), undefined)
    assert.ok(
      calledWith(
        warn,
        (context: { ctStoreKey?: string }) => context.ctStoreKey === 'eu-store',
        'Failed to read commercetools Store "eu-store".'
      )
    )
    assert.equal(degraded.mock.callCount(), 1)
    assert.equal(await priceChannel(stores), 'eu-channel')
    assert.equal(degraded.mock.callCount(), 1)
  })
})

type ProjectionsRequest = { queryArgs: Record<string, unknown> }

function productClient() {
  const get = mock.fn<(request: ProjectionsRequest) => unknown>(() => ({
    execute: async () => ({ body: { results: [] } }),
  }))
  return {
    client: { productProjections: () => ({ get }), ...tailoringApi().api },
    get,
  }
}

/** Whether a projections query asks for EUR prices in DE from the store's channel `eu-channel` */
const byEuChannel = ({ queryArgs }: ProjectionsRequest) =>
  queryArgs.priceCurrency === 'EUR' &&
  queryArgs.priceCountry === 'DE' &&
  queryArgs.priceChannel === 'eu-channel'

describe('product prices', () => {
  const languageProvider = { getCurrentLanguage: () => 'de-DE' }

  it("are selected by the store's distribution channel", async () => {
    const { client, get } = productClient()
    const service = new ProductService(
      client as never,
      languageProvider as never,
      fakeStores('eu-channel'),
      fakeTailoredSlugs(client)
    )

    await service.getProduct('shirt').catch(() => undefined)

    assert.ok(calledWith(get, byEuChannel))
  })

  it('are selected without a channel when the store has none', async () => {
    const { client, get } = productClient()
    const service = new ProductService(
      client as never,
      languageProvider as never,
      fakeStores(),
      fakeTailoredSlugs(client)
    )

    await service.getProduct('shirt').catch(() => undefined)

    assert.equal(
      'priceChannel' in get.mock.calls[0].arguments[0].queryArgs,
      false
    )
  })

  it("in search results are selected by the store's distribution channel", async () => {
    const { client, get } = productClient()
    const post = () => ({
      execute: async () => ({ body: { results: [{ id: 'p-1' }] } }),
    })
    const service = new ProductSearchService(
      { ...client, products: () => ({ search: () => ({ post }) }) } as never,
      languageProvider as never,
      {} as never,
      fakeStores('eu-channel')
    )

    await service.searchProducts({ query: 'shirt' } as never)

    assert.ok(calledWith(get, byEuChannel))
  })
})

describe('listing prices', () => {
  const languageProvider = { getCurrentLanguage: () => 'de-DE' }
  const noAttributes = { getFilterableAttributes: async () => [] }

  /** A search answering one product, a category to list, and the projections query that prices the product */
  function searchClient() {
    const { client, get } = productClient()
    const post = () => ({
      execute: async () => ({
        body: { results: [{ id: 'p-1' }], total: 1, facets: [] },
      }),
    })
    const categories = [[{ id: 'c-1', slug: { 'de-DE': 'shirts' } }]]
    const categoriesGet = () => {
      const results = categories.shift() ?? []
      return { execute: async () => ({ body: { results } }) }
    }
    return {
      client: {
        ...client,
        products: () => ({ search: () => ({ post }) }),
        categories: () => ({ get: categoriesGet }),
      },
      get,
    }
  }

  it("in faceted search results are selected by the store's distribution channel", async () => {
    const { client, get } = searchClient()
    const service = new ProductSearchService(
      client as never,
      languageProvider as never,
      noAttributes as never,
      fakeStores('eu-channel')
    )

    await service.searchProducts({ query: 'shirt', faceted: true } as never)

    assert.ok(calledWith(get, byEuChannel))
  })

  it("on category pages are selected by the store's distribution channel", async () => {
    const { client, get } = searchClient()
    const service = new ProductCollectionService(
      client as never,
      languageProvider as never,
      noAttributes as never,
      fakeStores('eu-channel')
    )

    await service.getProductCollection('shirts')

    assert.ok(calledWith(get, byEuChannel))
  })
})

type CartUpdate = { body: { actions: Record<string, unknown>[] } }

describe('a line added to the cart', () => {
  afterEach(() => mock.restoreAll())

  /** The cart update addToCart posts, with a store of these distribution channels */
  async function addToCart(stores: CommercetoolsStores) {
    const post = mock.fn<(update: CartUpdate) => unknown>(() => ({
      execute: async () => {
        throw new Error('stop after the call')
      },
    }))
    const client = {
      inStoreKeyWithStoreKeyValue: (): unknown => client,
      me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
    }
    // The stock check has tests of its own
    mock.method(
      CartService.prototype as unknown as { checkStock: () => unknown },
      'checkStock',
      async () => undefined
    )
    mock.method(
      CartService.prototype as unknown as { getCartVersion: () => unknown },
      'getCartVersion',
      async () => 3
    )
    const service = new CartService(
      { getClient: () => client } as never,
      { getClient: () => client } as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      stores
    )
    await service
      .addToCart('cart-1', 'product-1', '1', 1)
      .catch(() => undefined)
    return post.mock.calls[0].arguments[0].body.actions
  }

  it("is priced by the store's distribution channel, like the product page", async () => {
    const actions = await addToCart(fakeStores('eu-channel'))

    assert.equal(actions.length, 1)
    assert.partialDeepStrictEqual(actions[0], {
      action: 'addLineItem',
      distributionChannel: { typeId: 'channel', id: 'eu-channel' },
    })
  })

  /** addToCart over a store read that fails with `error`: what it rejects with, and whether it posted */
  async function addToCartFailing(error: Error) {
    silenceWarnings()
    const { stores } = fakeStoreClient(error)
    const post = mock.fn()
    // The stock check has tests of its own
    mock.method(
      CartService.prototype as unknown as { checkStock: () => unknown },
      'checkStock',
      async () => undefined
    )
    const service = new CartService(
      {
        getClient: () => ({
          me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
        }),
      } as never,
      {} as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      stores
    )
    const rejected = await service
      .addToCart('cart-1', 'product-1', '1', 1)
      .then(
        () => undefined,
        (e: Error) => e
      )
    return { rejected, posted: post.mock.callCount() > 0 }
  }

  it('is refused while the store cannot be read, rather than added without its channel', async () => {
    const { rejected, posted } = await addToCartFailing(new Error('down'))

    assert.equal(rejected?.message, 'down')
    assert.equal(posted, false)
  })

  it('is refused with a configuration error when the store key names no store, not as a missing product', async () => {
    const missing = notFound('ResourceNotFound')

    const { rejected, posted } = await addToCartFailing(missing)

    assert.equal(
      rejected?.message,
      'commercetools Store "eu-store" for "de-DE" could not be read'
    )
    assert.equal(rejected?.cause, missing)
    assert.equal(classifyCommercetoolsError(rejected), undefined)
    assert.equal(posted, false)
  })

  it('is refused with the error as it is on a 404 that is not a missing store (a wrong project key)', async () => {
    const wrongProject = notFound('General')

    assert.equal((await addToCartFailing(wrongProject)).rejected, wrongProject)
  })

  it('names no channel when the store has none', async () => {
    const [action] = await addToCart(fakeStores())

    assert.equal(action.action, 'addLineItem')
    assert.equal('distributionChannel' in action, false)
  })
})
