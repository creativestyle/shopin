import { Logger } from '@nestjs/common'
import { classifyCommercetoolsError } from '@integrations/commercetools-core'
import { CommercetoolsStores, resolveStoreKeys } from '../config/stores'
import { ProductService } from '../services/product.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { CartService } from '../services/cart.service'
import { descriptor } from '../descriptor'
import { fakeStores } from './fake-stores'

describe('store keys', () => {
  it('are read by the provider from COMMERCETOOLS_STORE_KEYS when the shop config gives none', () => {
    const config = {
      get: (name: string) =>
        name === 'COMMERCETOOLS_STORE_KEYS'
          ? 'en-US:env-us,de-DE:env-eu'
          : undefined,
    }
    expect(
      new CommercetoolsStores({}, config as never, {} as never).storeKey(
        'de-DE'
      )
    ).toBe('env-eu')
  })

  it("come from the demo's storeKeys, which `npm run use demo` writes into the shop config", () => {
    expect(resolveStoreKeys(descriptor.demo?.storeKeys, undefined)).toEqual({
      'en-US': 'us-store',
      'de-DE': 'eu-store',
    })
  })

  it('are required: with neither storeKeys nor COMMERCETOOLS_STORE_KEYS the BFF stops, naming both', () => {
    expect(() => resolveStoreKeys(undefined, undefined)).toThrow(
      "No commercetools Store for language \"en-US\": set storeKeys in the shop config's commerce options, e.g. { 'en-US': 'us-store' }, or COMMERCETOOLS_STORE_KEYS, e.g. en-US:us-store,de-DE:eu-store."
    )
  })

  it('come from COMMERCETOOLS_STORE_KEYS when the shop config gives no storeKeys, an empty pair skipped', () => {
    expect(
      resolveStoreKeys(undefined, ' en-US:env-us , de-DE:env-eu ,')
    ).toEqual({ 'en-US': 'env-us', 'de-DE': 'env-eu' })
  })

  it('take storeKeys over COMMERCETOOLS_STORE_KEYS per language; the variable fills the rest', () => {
    expect(
      resolveStoreKeys({ 'en-US': 'shop-us' }, 'en-US:env-us,de-DE:env-eu')
    ).toEqual({ 'en-US': 'shop-us', 'de-DE': 'env-eu' })
  })

  it.each(['en-US=us-store', 'en-US:a:b', ':us-store', 'en-US:'])(
    'refuse a COMMERCETOOLS_STORE_KEYS pair that is not language:storeKey (%s), naming it',
    (pair) => {
      expect(() =>
        resolveStoreKeys(undefined, `de-DE:eu-store,${pair}`)
      ).toThrow(
        `COMMERCETOOLS_STORE_KEYS: "${pair}" is not language:storeKey, e.g. en-US:us-store.`
      )
    }
  )

  it('refuse a language given twice in COMMERCETOOLS_STORE_KEYS, naming it', () => {
    expect(() =>
      resolveStoreKeys(undefined, 'en-US:us-store,de-DE:eu-store,en-US:other')
    ).toThrow('COMMERCETOOLS_STORE_KEYS: "en-US" is given twice.')
  })

  it('refuse a language the shop does not have in COMMERCETOOLS_STORE_KEYS, naming the variable', () => {
    expect(() =>
      resolveStoreKeys({ 'en-US': 'a', 'de-DE': 'b' }, 'en-GB:x')
    ).toThrow(
      'Unknown language "en-GB" in COMMERCETOOLS_STORE_KEYS. Languages: en-US, de-DE.'
    )
  })

  it('come from the storeKeys option, one per language', () => {
    expect(
      resolveStoreKeys({ 'en-US': 'shop-us', 'de-DE': 'shop-eu' }, undefined)
    ).toEqual({ 'en-US': 'shop-us', 'de-DE': 'shop-eu' })
  })

  it('refuse a storeKeys that is not { language: storeKey }, naming where it is set', () => {
    expect(() => resolveStoreKeys({ 'en-US': 42 }, undefined)).toThrow(
      "storeKeys in the shop config's commerce options must be { language: storeKey }"
    )
  })

  it('refuse a language the shop does not have, naming storeKeys', () => {
    expect(() => resolveStoreKeys({ 'en-GB': 'x' }, undefined)).toThrow(
      'Unknown language "en-GB" in storeKeys. Languages: en-US, de-DE.'
    )
  })
})

const notFound = (code: string) =>
  Object.assign(new Error('URI not found'), {
    statusCode: 404,
    body: { errors: [{ code }] },
  })

const STORE_KEYS = { 'en-US': 'us-store', 'de-DE': 'eu-store' }

function fakeStoreClient(...answers: (object | Error)[]) {
  const get = jest.fn()
  for (const answer of answers) {
    get.mockReturnValueOnce({
      execute: () =>
        answer instanceof Error
          ? Promise.reject(answer)
          : Promise.resolve({ body: answer }),
    })
  }
  const withKey = jest.fn().mockReturnValue({ get })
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

describe('the price channel', () => {
  afterEach(() => jest.restoreAllMocks())

  it("is the distribution channel of the language's store", async () => {
    const { stores, withKey } = fakeStoreClient({
      distributionChannels: [channel('eu-channel')],
    })

    await expect(priceChannel(stores)).resolves.toBe('eu-channel')
    expect(withKey).toHaveBeenCalledWith({ key: 'eu-store' })
  })

  it('is none when the store has no distribution channel', async () => {
    const { stores } = fakeStoreClient({ distributionChannels: [] })

    await expect(priceChannel(stores)).resolves.toBeUndefined()
  })

  it('is the first of several, and says which', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation()
    const { stores } = fakeStoreClient({
      distributionChannels: [channel('first'), channel('second')],
    })

    await expect(priceChannel(stores)).resolves.toBe('first')
    expect(log).toHaveBeenCalledWith(
      'commercetools Store "eu-store" has 2 distribution channels; prices use the first, "first".'
    )
  })

  it('reads the store once', async () => {
    const { stores, withKey } = fakeStoreClient({
      distributionChannels: [channel('eu-channel')],
    })

    await priceChannel(stores)
    await expect(priceChannel(stores)).resolves.toBe('eu-channel')
    expect(withKey).toHaveBeenCalledTimes(1)
  })

  it('is read again once five minutes have passed, so a Merchant Center change shows', async () => {
    jest.useFakeTimers()
    try {
      const { stores, withKey } = fakeStoreClient(
        { distributionChannels: [channel('old')] },
        { distributionChannels: [channel('new')] }
      )

      await priceChannel(stores)
      jest.advanceTimersByTime(5 * 60_000 - 1)
      await expect(priceChannel(stores)).resolves.toBe('old')
      expect(withKey).toHaveBeenCalledTimes(1)

      jest.advanceTimersByTime(1)
      await expect(priceChannel(stores)).resolves.toBe('new')
      expect(withKey).toHaveBeenCalledTimes(2)
    } finally {
      jest.useRealTimers()
    }
  })

  it('stays the earlier store when a read after five minutes fails, which is logged and tried again on the next request', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    jest.useFakeTimers()
    try {
      const { stores, withKey } = fakeStoreClient(
        { distributionChannels: [channel('old')] },
        new Error('down'),
        { distributionChannels: [channel('new')] }
      )

      await priceChannel(stores)
      jest.advanceTimersByTime(5 * 60_000)
      await expect(priceChannel(stores)).resolves.toBe('old')
      await expect(priceChannel(stores)).resolves.toBe('new')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(withKey).toHaveBeenCalledTimes(3)
    } finally {
      jest.useRealTimers()
    }
  })

  /** A write's price selection once a read after five minutes fails with `failure` */
  async function writeAfterFailedRefresh(failure: Error) {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    jest.useFakeTimers()
    try {
      const { stores } = fakeStoreClient(
        { distributionChannels: [channel('old')] },
        failure
      )
      await priceChannel(stores)
      jest.advanceTimersByTime(5 * 60_000)
      return await stores.priceSelection('de-DE', { required: true })
    } finally {
      jest.useRealTimers()
    }
  }

  it('stays the earlier one for a write when a read after five minutes fails', async () => {
    await expect(
      writeAfterFailedRefresh(new Error('down'))
    ).resolves.toMatchObject({ priceChannel: 'old' })
  })

  it('is refused for a write once the store no longer exists, though it was read before', async () => {
    await expect(
      writeAfterFailedRefresh(notFound('ResourceNotFound'))
    ).rejects.toEqual(
      new Error('commercetools Store "eu-store" for "de-DE" could not be read')
    )
  })

  it('is forgotten once the store no longer exists, so a later failure does not bring it back', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    jest.useFakeTimers()
    try {
      const down = new Error('down')
      const { stores } = fakeStoreClient(
        { distributionChannels: [channel('old')] },
        notFound('ResourceNotFound'),
        down,
        down
      )
      await expect(priceChannel(stores)).resolves.toBe('old')
      jest.advanceTimersByTime(5 * 60_000)
      await expect(priceChannel(stores)).resolves.toBeUndefined()
      await expect(priceChannel(stores)).resolves.toBeUndefined()
      await expect(
        stores.priceSelection('de-DE', { required: true })
      ).rejects.toBe(down)
    } finally {
      jest.useRealTimers()
    }
  })

  it('is none when the store read fails, and the next request reads it again', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const { stores } = fakeStoreClient(new Error('down'), {
      distributionChannels: [channel('eu-channel')],
    })

    await expect(priceChannel(stores)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ ctStoreKey: 'eu-store' }),
      'Failed to read commercetools Store "eu-store".'
    )
    await expect(priceChannel(stores)).resolves.toBe('eu-channel')
  })
})

function productClient() {
  const get = jest.fn().mockReturnValue({
    execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
  })
  return { client: { productProjections: () => ({ get }) }, get }
}

describe('product prices', () => {
  const languageProvider = { getCurrentLanguage: () => 'de-DE' }

  it("are selected by the store's distribution channel", async () => {
    const { client, get } = productClient()
    const service = new ProductService(
      client as never,
      languageProvider as never,
      fakeStores('eu-channel')
    )

    await service.getProduct('shirt').catch(() => undefined)

    expect(get).toHaveBeenCalledWith({
      queryArgs: expect.objectContaining({
        priceCurrency: 'EUR',
        priceCountry: 'DE',
        priceChannel: 'eu-channel',
      }),
    })
  })

  it('are selected without a channel when the store has none', async () => {
    const { client, get } = productClient()
    const service = new ProductService(
      client as never,
      languageProvider as never,
      fakeStores()
    )

    await service.getProduct('shirt').catch(() => undefined)

    expect(get.mock.calls[0][0].queryArgs).not.toHaveProperty('priceChannel')
  })

  it("in search results are selected by the store's distribution channel", async () => {
    const { client, get } = productClient()
    const post = jest.fn().mockReturnValue({
      execute: jest
        .fn()
        .mockResolvedValue({ body: { results: [{ id: 'p-1' }] } }),
    })
    const service = new ProductSearchService(
      { ...client, products: () => ({ search: () => ({ post }) }) } as never,
      languageProvider as never,
      {} as never,
      fakeStores('eu-channel')
    )

    await service.searchProducts({ query: 'shirt' } as never)

    expect(get).toHaveBeenCalledWith({
      queryArgs: expect.objectContaining({
        priceCurrency: 'EUR',
        priceCountry: 'DE',
        priceChannel: 'eu-channel',
      }),
    })
  })
})

describe('listing prices', () => {
  const languageProvider = { getCurrentLanguage: () => 'de-DE' }
  const noAttributes = { getFilterableAttributes: async () => [] }
  const channelQuery = {
    queryArgs: expect.objectContaining({
      priceCurrency: 'EUR',
      priceCountry: 'DE',
      priceChannel: 'eu-channel',
    }),
  }

  /** A search answering one product, a category to list, and the projections query that prices the product */
  function searchClient() {
    const { client, get } = productClient()
    const post = jest.fn().mockReturnValue({
      execute: jest.fn().mockResolvedValue({
        body: { results: [{ id: 'p-1' }], total: 1, facets: [] },
      }),
    })
    const categoriesGet = jest
      .fn()
      .mockReturnValueOnce({
        execute: jest.fn().mockResolvedValue({
          body: { results: [{ id: 'c-1', slug: { 'de-DE': 'shirts' } }] },
        }),
      })
      .mockReturnValue({
        execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
      })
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

    expect(get).toHaveBeenCalledWith(channelQuery)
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

    expect(get).toHaveBeenCalledWith(channelQuery)
  })
})

describe('a line added to the cart', () => {
  afterEach(() => jest.restoreAllMocks())

  /** The cart update addToCart posts, with a store of these distribution channels */
  async function addToCart(stores: CommercetoolsStores) {
    const post = jest.fn().mockReturnValue({
      execute: jest.fn().mockRejectedValue(new Error('stop after the call')),
    })
    const client = {
      me: () => ({ carts: () => ({ withId: () => ({ post }) }) }),
    }
    jest
      .spyOn(CartService.prototype as never, 'getCartVersion')
      .mockResolvedValue(3 as never)
    const service = new CartService(
      { getClient: () => client } as never,
      { getClient: () => client } as never,
      { getCurrentLanguage: () => 'de-DE' } as never,
      stores
    )
    await service
      .addToCart('cart-1', 'product-1', '1', 1)
      .catch(() => undefined)
    return post.mock.calls[0][0].body.actions
  }

  it("is priced by the store's distribution channel, like the product page", async () => {
    expect(await addToCart(fakeStores('eu-channel'))).toEqual([
      expect.objectContaining({
        action: 'addLineItem',
        distributionChannel: { typeId: 'channel', id: 'eu-channel' },
      }),
    ])
  })

  it('is refused while the store cannot be read, rather than added without its channel', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const { stores } = fakeStoreClient(new Error('down'))
    const post = jest.fn()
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

    await expect(
      service.addToCart('cart-1', 'product-1', '1', 1)
    ).rejects.toThrow('down')
    expect(post).not.toHaveBeenCalled()
  })

  /** addToCart over a store read that fails with `error`: what it rejects with, and whether it posted */
  async function addToCartFailing(error: Error) {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const { stores } = fakeStoreClient(error)
    const post = jest.fn()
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
      .catch((e: Error) => e)
    return { rejected, posted: post.mock.calls.length > 0 }
  }

  it('is refused with a configuration error when the store key names no store, not as a missing product', async () => {
    const missing = notFound('ResourceNotFound')

    const { rejected, posted } = await addToCartFailing(missing)

    expect(rejected).toEqual(
      new Error('commercetools Store "eu-store" for "de-DE" could not be read')
    )
    expect((rejected as Error).cause).toBe(missing)
    expect(classifyCommercetoolsError(rejected)).toBeUndefined()
    expect(posted).toBe(false)
  })

  it('is refused with the error as it is on a 404 that is not a missing store (a wrong project key)', async () => {
    const wrongProject = notFound('General')

    expect((await addToCartFailing(wrongProject)).rejected).toBe(wrongProject)
  })

  it('names no channel when the store has none', async () => {
    const [action] = await addToCart(fakeStores())

    expect(action).toMatchObject({ action: 'addLineItem' })
    expect(action).not.toHaveProperty('distributionChannel')
  })
})
