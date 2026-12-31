// A Modular project (variants as resources of their own) against the same catalog on a Classic one, over the fake project
import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { NotFoundException } from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import {
  InsufficientStockError,
  LineItemNotSoldError,
} from '@core/contracts/cart/cart'
import {
  PRODUCT_ATTRIBUTE_GROUPS,
  ServerClientService,
} from '@integrations/commercetools-core'
import { CommercetoolsStores } from '../config/stores'
import { TailoredSlugs } from '../config/tailored-slugs'
import { fetchLineItemProducts } from '../helpers/line-item-products'
import { mapShoppingListToWishlist } from '../mappers/wishlist'
import { CartService } from '../services/cart.service'
import { ProductCollectionService } from '../services/product-collection.service'
import { ProductSearchService } from '../services/product-search.service'
import { ProductService } from '../services/product.service'
import {
  assortmentWorld,
  FAKE_ENV,
  fakeCommercetools,
  type FakeProduct,
  type FakeSelection,
  type FakeWorld,
} from './support/fake-commercetools'

const realFetch = globalThis.fetch
const shownGroups = PRODUCT_ATTRIBUTE_GROUPS as string[]
afterEach(() => {
  globalThis.fetch = realFetch
  shownGroups.length = 0
})

/** Shirt 1 in sizes S, M and L with its material on the product, M short of stock; the store does not sell `excluded` */
function catalog(model: FakeWorld['model'], excluded = 'SKU-1-L'): FakeWorld {
  const variantExclusion = { skus: [excluded] }
  const selection: FakeSelection = {
    id: 'sel-ex',
    mode: 'IndividualExclusion',
    assignments: [{ productId: 'prod-1', variantExclusion }],
  }
  const world = assortmentWorld({
    id: 'us-id',
    key: 'us-store',
    channel: 'us-channel',
    selections: excluded ? [{ selection, active: true }] : [],
  })
  const [shirt, ...others] = world.products as [FakeProduct, ...FakeProduct[]]
  const sizes = [shirt.masterVariant, ...shirt.variants].map((v, i) => ({
    ...v,
    price: { ...v.price, value: { ...v.price.value, centAmount: 1000 + i } },
    attributes: [{ name: 'size', value: 'SML'[i] }],
    ...(i === 1 && { availability: { availableQuantity: 2 } }),
  }))
  const definitions = Object.entries({ size: 'Variant', material: 'Product' })
  const sized = {
    ...shirt,
    attributes: [{ name: 'material', value: 'Cotton' }],
    productType: {
      typeId: 'product-type',
      id: 'type-1',
      obj: {
        attributes: definitions.map(([name, level]) => {
          return { name, level, type: { name: 'text' } }
        }),
      },
    },
    masterVariant: sizes[0]!,
    variants: sizes.slice(1),
  }
  return { ...world, products: [sized, ...others], model }
}

/** The product with `count` variants from number `from`, each with a size, price and image of its own */
function inSizes(
  product: FakeProduct,
  count: number,
  from = 1,
  defaultNumber = from
): FakeProduct {
  const { price, ...variant } = product.masterVariant
  const variants = Array.from({ length: count }, (_, i) => ({
    ...variant,
    id: from + i,
    sku: `${product.id}-${from + i}`,
    price: { ...price, value: { ...price.value, centAmount: from + i } },
    images: [
      { url: `https://img.test/${from + i}`, dimensions: { w: 1, h: 1 } },
    ],
    attributes: [{ name: 'size', value: `size ${from + i}` }],
  }))
  const [masterVariant] = variants.splice(defaultNumber - from, 1)
  return { ...product, masterVariant: masterVariant!, variants }
}

/** The services over the real client on this project; `answer` may take a request over by its path */
function shop(
  world: FakeWorld,
  answer?: (path: string) => Response | undefined
) {
  const fake = fakeCommercetools(world)
  const reads = { now: 0, most: 0 }
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname.replace('/fake-project', '')
    reads.most = Math.max(reads.most, ++reads.now)
    try {
      return answer?.(path) ?? (await fake.fetch(input, init))
    } finally {
      reads.now--
    }
  }
  const config = {
    get: (key: string) => FAKE_ENV[key],
    getOrThrow: (key: string) => FAKE_ENV[key],
  } as ConfigService
  const server = new ServerClientService(config)
  const client = server.getClient()
  const language = { getCurrentLanguage: () => 'en-US' as const }
  const attributes = { getFilterableAttributes: async () => [] } as never
  const storeKeys = { 'en-US': 'us-store', 'de-DE': 'us-store' }
  const stores = new CommercetoolsStores({ storeKeys }, config, server)
  const slugs = new TailoredSlugs(server)
  const user = { getClient: async () => client } as never
  return {
    client,
    reads,
    product: new ProductService(client, language, stores, slugs),
    search: new ProductSearchService(client, language, attributes, stores),
    listing: new ProductCollectionService(client, language, attributes, stores),
    cart: new CartService(user, server, language, stores),
    /** The queries sent to `path`, decoded */
    asked: (path: string) =>
      fake.requests
        .map((r) => new URL(r.path, 'http://fake'))
        .filter((url) => url.pathname === path)
        .map((url) => url.searchParams),
    added: () =>
      fake.requests
        .filter((r) => r.method === 'POST' && /\/carts\/./.test(r.path))
        .map((r) => (r.body as { actions: unknown[] }).actions),
  }
}
type Shop = ReturnType<typeof shop>

const VARIANTS = '/variant-projections'
const cartProducts = async (client: Shop['client'], ...ids: string[]) => {
  const cart = { lineItems: ids.map((productId) => ({ productId })) }
  return [...(await fetchLineItemProducts(client, cart as never)).values()]
}

/** Every read of products there is, by the page that makes it */
const everyRead = {
  page: ({ product }: Shop) => product.getProduct('shirt-1'),
  search: ({ search }: Shop) =>
    search.searchProducts({ query: 'shirt', faceted: true }),
  suggestions: ({ search }: Shop) => search.searchProducts({ query: 'shirt' }),
  listing: ({ listing }: Shop) => listing.getProductCollection('shirts'),
  reorder: ({ product }: Shop) =>
    product.getSaleStatus([
      { productId: 'prod-1', variantId: '2' },
      { productId: 'prod-1', variantId: '3' },
      { productId: 'prod-1', variantId: '9' },
    ]),
  reorderBySku: ({ product }: Shop) =>
    product.getSaleStatus([
      { productId: 'prod-1', sku: 'SKU-1-M' },
      { productId: 'prod-2' },
    ]),
  cartLines: async ({ client }: Shop) => {
    const [shirt] = await cartProducts(client, 'prod-1')
    return [shirt!.masterVariant, ...shirt!.variants!].map((v) => v.attributes)
  },
  wishlist: ({ client }: Shop) =>
    mapShoppingListToWishlist(
      {
        id: 'list',
        version: 1,
        lineItems: [{ id: 'line', productId: 'prod-1', variant: { id: 2 } }],
      } as never,
      'en-US',
      client,
      { priceCurrency: 'USD', priceCountry: 'US' },
      'us-store'
    ),
}

describe('a Modular project', () => {
  for (const [name, read] of Object.entries(everyRead)) {
    it(`answers the ${name} read as a Classic one, which asks for no variant and no stock`, async () => {
      const classic = shop(catalog(undefined))
      const expected = await read(classic)
      assert.deepEqual(classic.asked(VARIANTS), [])
      assert.deepEqual(classic.asked('/inventory'), [])

      const modular = shop(catalog('Modular'))
      assert.deepEqual(await read(modular), expected)
      assert.equal(modular.asked(VARIANTS).length, 1)
    })
  }

  it('shows on the product page the size only as a selector, the sold sizes, and the price of the one chosen', async () => {
    const { product } = await shop(catalog('Modular')).product.getProduct(
      'shirt-1',
      '2'
    )

    const [size, ...others] = product.configurableOptions ?? []
    assert.deepEqual(others, [])
    assert.deepEqual(size?.options, [{ label: 'S' }, { label: 'M' }])
    assert.equal(product.variantId, '2')
    assert.equal(product.price?.regularPriceInCents, 1001)
    assert.equal(product.variants?.[1]?.availableQuantity, 2)
  })

  for (const model of [undefined, 'Modular'] as const) {
    it(`shows a named group’s product attribute, tailored by the store, and the chosen variant’s (${model ?? 'Classic'})`, async () => {
      shownGroups.push('facts')
      const attributes = [{ key: 'material' }, { key: 'size' }]
      const tailored = {
        id: 'tailoring-1',
        product: { id: 'prod-1' },
        published: true,
        current: { attributes: [{ name: 'material', value: 'Linen' }] },
      }
      const answers: Record<string, object> = {
        '/attribute-groups': { key: 'facts', name: {}, attributes },
        '/in-store/key=us-store/product-tailoring': tailored,
      }
      const attributesOf = async (asked: string) => {
        const { product } = shop(catalog(model), (path) =>
          answers[path]
            ? Response.json({ results: [answers[path]] })
            : undefined
        )
        return (await product.getProduct('shirt-1', asked)).product
          .attributeGroups
      }
      const facts = (material: string, size: string) => {
        const shown = Object.entries({ material, size })
        const values = shown.map(([name, value]) => ({
          name,
          label: name,
          value,
        }))
        return [{ key: 'facts', label: 'facts', attributes: values }]
      }

      assert.deepEqual(await attributesOf('2'), facts('Linen', 'M'))
      delete answers['/in-store/key=us-store/product-tailoring']
      assert.deepEqual(await attributesOf('1'), facts('Cotton', 'S'))
    })
  }

  for (const [total, pages] of [
    [500, 1],
    [501, 2],
    [10_000, 20],
  ] as const) {
    it(`shows all ${total} variants of a product in the selector, in ${pages} reads, few at a time`, async () => {
      const world = catalog('Modular', '')
      const products = [inSizes(world.products[1]!, total)]
      const modular = shop({ ...world, products })

      const { product } = await modular.product.getProduct('shirt-2')

      assert.equal(product.configurableOptions?.[0]?.options.length, total)
      assert.equal(product.variants?.length, total)
      assert.equal(modular.asked(VARIANTS).length, pages)
      assert.ok(modular.reads.most <= 5, `${modular.reads.most} at a time`)
    })
  }

  it('reads products with more variants together than an offset reaches in halves', async () => {
    const world = catalog('Modular')
    const products = world.products.slice(1).map((p) => inSizes(p, 5_500))
    const { client } = shop({ ...world, products })

    const found = await cartProducts(client, 'prod-2', 'prod-3')

    assert.deepEqual(
      found.map((p) => 1 + (p.variants?.length ?? 0)),
      [5_500, 5_500]
    )
  })

  const both = 'product(id in ("prod-2", "prod-3"))'
  const first = 'product(id in ("prod-2"))'
  for (const [why, count, defaultNumber, others, reads] of [
    ['one request when all fit in it', 498, 50, 2, [both]],
    ['the default a full page left out', 600, 50, 700, [both, first, first]],
    ['a product a full page left out', 600, 50, 2, [both, both]],
    ['a second variant a full page left out', 600, 50, 102, [both, both]],
    [
      'no read after the default',
      5_000,
      3_000,
      9_000,
      [both, ...Array(6).fill(first)],
    ],
  ] as const) {
    it(`shows cards of the default variants: ${why}`, async () => {
      const world = catalog('Modular')
      const [, second, third] = world.products
      const products = [
        inSizes(second!, count, 1, defaultNumber),
        inSizes(third!, 2, others - 1, others),
      ]
      const modular = shop({ ...world, products })

      const { productList } =
        await modular.listing.getProductCollection('shirts')

      assert.deepEqual(
        productList.map((p) => [
          p.variantId,
          p.price?.regularPriceInCents,
          p.image?.src,
          (p.variantCount ?? 0) > 1,
        ]),
        [defaultNumber, others].map((n) => [
          `${n}`,
          n,
          `https://img.test/${n}`,
          true,
        ])
      )
      assert.deepEqual(
        modular.asked(VARIANTS).map((q) => q.get('where')),
        reads
      )
    })
  }

  for (const page of ['page', 'listing', 'search'] as const) {
    it(`asks for the ${page} read’s prices in the store’s currency, country and channel`, async () => {
      const modular = shop(catalog('Modular'))
      await everyRead[page](modular)
      const [query] = modular.asked(VARIANTS)
      assert.partialDeepStrictEqual(Object.fromEntries(query!), {
        priceCurrency: 'USD',
        priceCountry: 'US',
        priceChannel: 'us-channel',
      })
    })
  }

  for (const [why, defaultId, expected] of [
    ['its default variant', 3, '3'],
    ['the lowest number without a default', undefined, '1'],
  ] as const) {
    it(`opens a product on ${why}`, async () => {
      const variant = (variantId: number) => ({
        variantId,
        product: { id: 'prod-2' },
        default: variantId === defaultId,
      })
      const { product } = shop(catalog('Modular', ''), (path) =>
        path === VARIANTS
          ? Response.json({ results: [2, 3, 1].map(variant), total: 3 })
          : undefined
      )

      assert.equal(
        (await product.getProduct('shirt-2')).product.variantId,
        expected
      )
    })
  }
})

describe('adding to the cart on a Modular project', () => {
  /** Adds to a new cart: the error, if any, and the variant ids of the lines commercetools was asked to add */
  async function add(
    modular: Shop,
    productId: string,
    variantId?: string,
    quantity = 1
  ) {
    const { id } = await modular.cart.createCart()
    const error: unknown = await modular.cart
      .addToCart(id, productId, variantId, quantity)
      .then(
        () => undefined,
        (e: unknown) => e
      )
    const lines = modular.added().flat() as { variantId?: number }[]
    return { error, lines: lines.map((line) => line.variantId) }
  }

  const none = undefined
  for (const [why, world, asked, sent] of [
    ['the chosen variant', catalog('Modular'), '2', 2],
    ['the first variant for none', catalog('Modular', ''), none, 1],
    ['the first offered one', catalog('Modular', 'SKU-1-S'), none, 2],
    ['none on a Classic project', catalog(undefined, ''), none, none],
  ] as const) {
    it(`sends ${why}`, async () => {
      assert.deepEqual((await add(shop(world), 'prod-1', asked)).lines, [sent])
    })
  }

  it('names the variant of every line of a reorder', async () => {
    const modular = shop(catalog('Modular', ''))
    const { id } = await modular.cart.createCart()

    await modular.cart.addLineItems(id, [
      { productId: 'prod-1', variantId: '3', quantity: 1 },
      { productId: 'prod-2', quantity: 1 },
    ])

    assert.partialDeepStrictEqual(modular.added(), [
      [{ variantId: 3 }, { variantId: 1 }],
    ])
  })

  it('refuses a variant the store excludes, and one past its stock, before the cart changes', async () => {
    const excluded = await add(shop(catalog('Modular')), 'prod-1', '3')
    assert.ok(excluded.error instanceof LineItemNotSoldError)
    const short = await add(shop(catalog('Modular')), 'prod-1', '2', 3)
    assert.ok(short.error instanceof InsufficientStockError)
    assert.equal(short.error.availableQuantity, 2)
    assert.deepEqual([...excluded.lines, ...short.lines], [])
  })

  it('neither lists, opens nor adds a product without a published variant', async () => {
    const world = catalog('Modular', '')
    const products = world.products.map((p) =>
      p.id === 'prod-2' ? { ...p, masterVariant: undefined as never } : p
    )
    const modular = shop({ ...world, products })

    const { productList } = await modular.listing.getProductCollection('shirts')
    assert.deepEqual(
      productList.map((p) => p.id),
      ['prod-1', 'prod-3']
    )
    await assert.rejects(
      modular.product.getProduct('shirt-2'),
      NotFoundException
    )
    const { error, lines } = await add(modular, 'prod-2')
    assert.ok(error instanceof LineItemNotSoldError)
    assert.deepEqual(lines, [])
  })

  for (const path of [VARIANTS, '/inventory']) {
    it(`fails with a failed read of ${path}: no half product, no line`, async () => {
      const failing = () =>
        shop(catalog('Modular'), (asked) =>
          asked === path ? new Response('{}', { status: 500 }) : undefined
        )
      const down = { statusCode: 500 }

      await assert.rejects(everyRead.page(failing()), down)
      const { error, lines } = await add(failing(), 'prod-1', '2')
      assert.partialDeepStrictEqual(error, down)
      assert.deepEqual(lines, [])
      if (path === VARIANTS) {
        await assert.rejects(everyRead.listing(failing()), down)
      }
    })
  }
})
