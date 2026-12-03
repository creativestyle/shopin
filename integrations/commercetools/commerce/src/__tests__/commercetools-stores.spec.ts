import { Logger } from '@nestjs/common'
import { CommercetoolsStores, resolveStoreKeys } from '../config/stores'
import { ProductService } from '../services/product.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { CartService } from '../services/cart.service'
import { fakeStores } from './fake-stores'

describe('store keys', () => {
  it('come from the storeKeys option, one per language', () => {
    expect(
      resolveStoreKeys({ 'en-US': 'shop-us', 'de-DE': 'shop-eu' }, undefined)
    ).toEqual({ 'en-US': 'shop-us', 'de-DE': 'shop-eu' })
  })

  it('come from COMMERCETOOLS_STORE_KEYS for a language the option leaves out', () => {
    expect(
      resolveStoreKeys({ 'en-US': 'us-store' }, 'en-US:env-us,de-DE:env-eu')
    ).toEqual({ 'en-US': 'us-store', 'de-DE': 'env-eu' })
  })

  it('come from COMMERCETOOLS_STORE_KEYS alone when there is no option', () => {
    expect(resolveStoreKeys(undefined, 'en-US:env-us,de-DE:env-eu')).toEqual({
      'en-US': 'env-us',
      'de-DE': 'env-eu',
    })
  })

  it('refuse a language with neither, naming both places to set it', () => {
    expect(() => resolveStoreKeys({ 'en-US': 'us-store' }, '')).toThrow(
      'No commercetools Store for language "de-DE": set storeKeys in the shop config\'s commerce options or COMMERCETOOLS_STORE_KEYS (e.g. en-US:us-store,de-DE:eu-store).'
    )
  })

  it('refuse a language the shop does not have', () => {
    expect(() =>
      resolveStoreKeys(
        { 'en-US': 'us-store', 'de-DE': 'eu-store', 'fr-FR': 'fr-store' },
        undefined
      )
    ).toThrow('Unknown language "fr-FR". Languages: en-US, de-DE.')
    expect(() =>
      resolveStoreKeys(undefined, 'en-US:a,de-DE:b,fr-FR:c')
    ).toThrow('Unknown language "fr-FR". Languages: en-US, de-DE.')
  })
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
  const stores = new CommercetoolsStores({ storeKeys: STORE_KEYS }, {
    getClient: () => client,
  } as never)
  return { stores, withKey }
}

const channel = (id: string) => ({ typeId: 'channel', id })
const priceChannel = async (stores: CommercetoolsStores) =>
  (await stores.priceSelection('de-DE')).priceChannel

describe('the store per language', () => {
  const env = process.env.COMMERCETOOLS_STORE_KEYS
  afterEach(() => {
    process.env.COMMERCETOOLS_STORE_KEYS = env
  })

  it('comes from COMMERCETOOLS_STORE_KEYS when the shop config gives no option', () => {
    process.env.COMMERCETOOLS_STORE_KEYS = 'en-US:env-us,de-DE:env-eu'

    const stores = new CommercetoolsStores({}, {} as never)

    expect(stores.storeKey('de-DE')).toBe('env-eu')
  })
})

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

  it('names no channel when the store has none', async () => {
    const [action] = await addToCart(fakeStores())

    expect(action).toMatchObject({ action: 'addLineItem' })
    expect(action).not.toHaveProperty('distributionChannel')
  })
})
