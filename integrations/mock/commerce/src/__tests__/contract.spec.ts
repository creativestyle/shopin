import assert from 'node:assert/strict'
import { it } from 'node:test'
import { ConflictException, Global, Module } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { PinoLogger } from 'nestjs-pino'
import { COMMERCE_SESSION_TOKEN, type SortOption } from '@config/constants'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { CommerceOwner } from '@core/contracts/core/request-providers'
import type { Port } from '@core/integration-kit'
import { commerceContract } from '@core/integration-kit/testing'
import { MockApiModule, deliverOrder, integration, shipOrder } from '..'
import { CURRENCY_PRICES, STOCK_PRODUCTS } from '../generators'
import { orderStore } from '../services/order.service'

let owner: CommerceOwner | undefined
type Language = 'en-US' | 'de-DE'
let language: Language = 'en-US'
const CURRENCIES = { 'en-US': 'USD', 'de-DE': 'EUR' } as const
const silent = () => undefined
const { desk, lamp, chair } = CURRENCY_PRICES
const BEST_SELLING = [desk, lamp, chair]
let bestSellingOrder: string[] | undefined = BEST_SELLING

/** What the BFF provides every integration: the request's language, the session's owner and a logger */
@Global()
@Module({
  providers: [
    {
      provide: LANGUAGE_TOKEN,
      useValue: { getCurrentLanguage: () => language },
    },
    {
      provide: COMMERCE_SESSION_TOKEN,
      useValue: { getOwner: async () => owner },
    },
    {
      provide: PinoLogger,
      useValue: {
        setContext: silent,
        info: silent,
        warn: silent,
        error: silent,
        debug: silent,
      },
    },
  ],
  exports: [LANGUAGE_TOKEN, COMMERCE_SESSION_TOKEN, PinoLogger],
})
class BffStandIn {}

type Services = ReturnType<Port<'commerce'>['getServices']>

async function contract(
  sabotage?: (services: Services) => void,
  shopper: Language = 'en-US'
) {
  language = shopper
  const app = await Test.createTestingModule({
    imports: [BffStandIn, MockApiModule],
  }).compile()
  const port = await app.resolve<Port<'commerce'>>(integration.port)
  const services = port.getServices()
  sabotage?.(services)
  return commerceContract({
    services,
    actAs: (next) => (owner = next),
    discountCode: 'SAVE10',
    limitedStockSlug: STOCK_PRODUCTS.partlySoldOut,
    currencyPriced: {
      slug: CURRENCY_PRICES.categorySlug,
      currency: CURRENCIES[shopper],
    },
    ...(bestSellingOrder && {
      bestSelling: {
        slug: CURRENCY_PRICES.categorySlug,
        order: bestSellingOrder,
      },
    }),
    deliverOrder: async (orderId) => {
      shipOrder(orderId, 1)
      deliverOrder(orderId)
    },
  })
}

for (const shopper of ['en-US', 'de-DE'] as const) {
  it(`holds the commerce contract in ${shopper}`, async () => {
    assert.deepEqual(await contract(undefined, shopper), [])
  })
}

for (const [name, answer] of [
  ['is no collection', () => Promise.reject(new Error('not found'))],
  ['lists nothing', undefined],
] as const) {
  it(`finds a product past a first navigation entry that ${name}`, async () => {
    const problems = await contract((s) => {
      const { getNavigation } = s.navigationService
      s.navigationService.getNavigation = async () => {
        const navigation = await getNavigation.call(s.navigationService)
        return {
          ...navigation,
          items: [
            { ...navigation.items[0]!, href: '/none' },
            ...navigation.items,
          ],
        }
      }
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (slug, ...rest) => {
        const found = await getProductCollection.call(
          collections,
          slug === 'none' ? CURRENCY_PRICES.categorySlug : slug,
          ...rest
        )
        return slug !== 'none'
          ? found
          : ((await answer?.()) ?? { ...found, productList: [] })
      }
    })
    assert.deepEqual(problems, [])
  })
}

it('names an offered best-selling whose order the test does not give', async () => {
  bestSellingOrder = undefined
  const [problem, ...others] = await contract().finally(
    () => (bestSellingOrder = BEST_SELLING)
  )
  assert.match(problem ?? '', /^getProductCollection threw: .*names no/)
  assert.deepEqual(others, [])
})

/** A port that does not offer best-selling, and lists a link to it by the sort `fallback` answers */
const withoutOffer = (fallback: () => SortOption) => (s: Services) => {
  const collections = s.productCollectionService
  const { getProductCollection } = collections
  collections.getProductCollection = async (...args) => {
    if (args[3] === 'best-selling') {
      args[3] = fallback()
    }
    const found = await getProductCollection.apply(collections, args)
    return { ...found, bestSelling: undefined }
  }
}
const failing = () => {
  throw new Error('no such sort')
}
for (const [verb, answer, sabotage, problems] of [
  ['takes', 'by newest', withoutOffer(() => 'newest'), /^$/],
  [
    'names',
    'with the sort left as it is',
    withoutOffer(() => 'best-selling'),
    /^[^,]*, but [^,]* does not list by newest$/,
  ],
  ['names', 'by an error', withoutOffer(failing), /^[^,]*: no such sort$/],
] as const) {
  it(`${verb} a port without best-selling that answers a link to it ${answer}`, async () => {
    bestSellingOrder = undefined
    const found = await contract(sabotage).finally(
      () => (bestSellingOrder = BEST_SELLING)
    )
    assert.match(found.join(), problems)
  })
}

it('names a port without best-selling whose test names an order', async () => {
  const problems = await contract(withoutOffer(() => 'newest'))
  assert.match(problems.join(), /but best-selling is not offered/)
})

// The suite itself: a write that answers a valid shape but does nothing is named
const storeConfig = (shippingCountries: string[]) => (s: Services) =>
  (s.storeConfigService.getStoreConfig = async () => ({
    shippingCountries,
    projectCountries: ['US'],
  }))
type Sabotage = [string, (services: Services) => void, string?, Language?]
const sabotages: Sabotage[] = [
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = (slug, page, limit, sort, ...rest) =>
        getProductCollection.call(
          collections,
          slug,
          page,
          limit,
          sort === 'best-selling' ? 'newest' : sort,
          ...rest
        )
    },
    'ignores best-selling',
  ],
  [
    'getProductCollection',
    (s) => {
      // the first entry that lists products answers one more than the page asks for, the later ones a valid page
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      let over = true
      collections.getProductCollection = async (slug, page, limit) => {
        const found = await getProductCollection.call(
          collections,
          slug,
          page,
          limit
        )
        const first = found.productList[0]
        if (!first || !over) {
          return found
        }
        over = false
        return { ...found, productList: Array((limit ?? 0) + 1).fill(first) }
      }
    },
    'one product more than the page asks for',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => ({
        ...(await getProductCollection.apply(collections, args)),
        total: 0,
      })
    },
    'a total below the products it lists',
  ],
  [
    'getProductCollection',
    (s) => {
      // as a range over every currency's prices reaches past the shopper's
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        return {
          ...found,
          priceRange: found.priceRange && {
            ...found.priceRange,
            maxPriceInCents: found.priceRange.maxPriceInCents + 3000,
          },
        }
      }
    },
    'a price range past the prices the cards show',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = (slug, page, limit, _sort, ...rest) =>
        getProductCollection.call(
          collections,
          slug,
          page,
          limit,
          undefined,
          ...rest
        )
    },
    'ignores the price sort',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = (slug, page, limit, sort, filters) =>
        getProductCollection.call(collections, slug, page, limit, sort, filters)
    },
    'ignores the sale filter',
  ],
  [
    'getProductCollection',
    (s) => {
      // as a sale filter on any currency's discount lists the product discounted elsewhere
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        if (!args[5]) {
          return found
        }
        const all = await getProductCollection.call(
          collections,
          args[0],
          1,
          100
        )
        const other = all.productList.find(
          (card) => !found.productList.some((listed) => listed.id === card.id)
        )
        return other
          ? {
              ...found,
              productList: [...found.productList, other],
              total: found.total + 1,
            }
          : found
      }
    },
    'lists a product not discounted in the currency on sale',
  ],
  [
    'getProductCollection',
    (s) => {
      // as a platform that prices in USD whatever the shopper's currency
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        return {
          ...found,
          productList: found.productList.map((card) => ({
            ...card,
            price: card.price && { ...card.price, currency: 'USD' },
          })),
        }
      }
    },
    "cards priced in USD in the de-DE shopper's listing",
    'de-DE',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        return {
          ...found,
          priceRange: found.priceRange && {
            ...found.priceRange,
            currency: 'USD',
          },
        }
      }
    },
    'a price range in another currency than the cards',
    'de-DE',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        const regular = found.productList.map(
          (card) => card.price?.regularPriceInCents ?? 0
        )
        return {
          ...found,
          priceRange: found.priceRange && {
            ...found.priceRange,
            minPriceInCents: Math.min(...regular),
            maxPriceInCents: Math.max(...regular),
          },
        }
      }
    },
    'a price range over the regular prices',
    'de-DE',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        const sort = args[3]
        if (sort !== 'price-asc' && sort !== 'price-desc') {
          return found
        }
        const direction = sort === 'price-asc' ? 1 : -1
        const regular = (card: (typeof found.productList)[number]) =>
          card.price?.regularPriceInCents ?? 0
        return {
          ...found,
          productList: [...found.productList].sort(
            (a, b) => direction * (regular(a) - regular(b))
          ),
        }
      }
    },
    'sorts by the regular price',
    'de-DE',
  ],
  [
    'getProductCollection',
    (s) => {
      const collections = s.productCollectionService
      const { getProductCollection } = collections
      collections.getProductCollection = async (...args) => {
        const found = await getProductCollection.apply(collections, args)
        return {
          ...found,
          priceRange: found.priceRange && {
            ...found.priceRange,
            fractionDigits: (found.priceRange.fractionDigits ?? 2) + 1,
          },
        }
      }
    },
    'a price range in other decimal places than the cards',
  ],
  [
    'getProduct',
    (s) => {
      const products = s.productService
      const { getProduct } = products
      products.getProduct = async (slug) => {
        const found = await getProduct.call(products, slug)
        return { ...found, product: { ...found.product, name: '' } }
      }
    },
    'a product without a name',
  ],
  [
    'getProduct',
    (s) => {
      const products = s.productService
      const { getProduct } = products
      products.getProduct = async (slug) => {
        const found = await getProduct.call(products, slug)
        return { ...found, product: { ...found.product, id: '' } }
      }
    },
    'a product without an id',
  ],
  [
    'getSaleStatus',
    (s) =>
      (s.productService.getSaleStatus = async (variants) =>
        variants.map(() => ({ sold: true }))),
    'every product sold, an unknown one too',
  ],
  [
    'addLineItems',
    (s) => {
      // Not through addToCart: the mock's addToCart adds through addLineItems
      const carts = s.cartService
      const { addLineItems } = carts
      carts.addLineItems = (id, [first], ...rest) =>
        addLineItems.call(carts, id, [first!], ...rest)
    },
    'adds only the first line',
  ],
  [
    'addLineItems',
    (s) => {
      const carts = s.cartService
      const { addLineItems } = carts
      carts.addLineItems = async (id, items) => {
        for (const item of items) {
          await addLineItems.call(carts, id, [item])
        }
        return carts.getCart(id)
      }
    },
    'adds the lines before the refused one',
  ],
  [
    'getProduct',
    (s) => {
      const products = s.productService
      const { getProduct } = products
      products.getProduct = async (slug) => {
        const found = await getProduct.call(products, slug)
        const variants = found.product.variants?.map(({ id, attributes }) => ({
          id,
          attributes,
        }))
        return { ...found, product: { ...found.product, variants } }
      }
    },
    'no stock on the variants',
  ],
  [
    'addToCart',
    (s) => {
      const carts = s.cartService
      carts.addToCart = (id, productId, variantId, quantity) =>
        carts.addLineItems(id, [
          { productId, variantId, quantity: quantity ?? 1 },
        ])
    },
    'adds past the stock',
  ],
  [
    'getStoreConfig',
    storeConfig([]),
    'no shipping country, as a failed store read leaves',
  ],
  [
    'getStoreConfig',
    storeConfig(['XX']),
    'a shipping country the project does not list',
  ],
  [
    'updateCartItem',
    (s) => (s.cartService.updateCartItem = (id) => s.cartService.getCart(id)),
  ],
  [
    'removeCartItem',
    (s) => (s.cartService.removeCartItem = (id) => s.cartService.getCart(id)),
  ],
  [
    'adoptGuest',
    (s) => (s.customerLinkService.adoptGuest = async () => undefined),
  ],
  [
    'getOrders',
    (s) =>
      (s.orderService.getOrders = async () => ({
        orders: [],
        total: 0,
        offset: 0,
        limit: 10,
      })),
  ],
  [
    'getOrders',
    (s) => {
      const getOrders = s.orderService.getOrders.bind(s.orderService)
      s.orderService.getOrders = (request) =>
        getOrders({ ...request, withReturns: undefined })
    },
    'ignores the returns filter',
  ],
  [
    'addDiscountCode',
    (s) => (s.cartService.addDiscountCode = (id) => s.cartService.getCart(id)),
  ],
  [
    'changeCustomerEmail',
    (s) =>
      (s.customerService.changeCustomerEmail = async () => {
        throw new TypeError('a bug, not a refusal')
      }),
    'throws a bug',
  ],
  [
    'changeCustomerEmail',
    (s) =>
      (s.customerService.changeCustomerEmail = () =>
        s.customerService.getCurrentCustomer()),
    'changes nothing',
  ],
  [
    'getOrder',
    (s) => {
      const { createOrder } = s.paidOrderService
      let last: Awaited<ReturnType<typeof createOrder>>
      s.paidOrderService.createOrder = async (cartId, payment) =>
        (last = await createOrder.call(s.paidOrderService, cartId, payment))
      s.orderService.getOrder = async () => last!
    },
    'hands any caller the order last created',
  ],
  [
    'getOrder',
    (s) => {
      const { createOrder } = s.paidOrderService
      const { getOrder } = s.orderService
      let last: Awaited<ReturnType<typeof createOrder>>
      s.paidOrderService.createOrder = async (cartId, payment) =>
        (last = await createOrder.call(s.paidOrderService, cartId, payment))
      s.orderService.getOrder = async (id) =>
        owner && 'customerId' in owner
          ? last!
          : getOrder.call(s.orderService, id)
    },
    'hands any signed-in customer the order last created',
  ],
  [
    'createReturn',
    (s) => (s.orderService.createReturn = (id) => s.orderService.getOrder(id)),
    'records nothing',
  ],
  [
    'createReturn',
    (s) => {
      const orders = s.orderService
      const { createReturn, getOrder } = orders
      // the order's version now, whatever the BFF checked
      orders.createReturn = async (id, ...rest) =>
        createReturn.call(
          orders,
          id,
          (await getOrder.call(orders, id)).version ?? 0,
          rest[1]
        )
    },
    'writes at any version',
  ],
]
for (const [method, sabotage, label, shopper] of sabotages) {
  it(`names a ${method} that does nothing or the wrong thing${label ? `: ${label}` : ''}`, async () => {
    const problems = await contract(sabotage, shopper)
    assert.ok(
      problems.some(
        (p) => p.startsWith(`${method}:`) || p.startsWith(`${method} threw`)
      ),
      problems.join('\n')
    )
  })
}

it('names a createReturn that returns items of another owner', async () => {
  const problems = await contract((s) => {
    const orders = s.orderService
    // straight to the store at the order's version, whoever asks
    orders.createReturn = async (id, version, request) => {
      const order = orderStore.get(id)!
      if ((order.version ?? 0) !== version) {
        throw new ConflictException('The order changed')
      }
      const returned = {
        ...order,
        version: version + 1,
        returnItems: [
          ...order.returnItems,
          ...request.items.map((item, index) => ({
            id: `sabotage-${version}-${index}`,
            lineItemId: item.lineItemId,
            quantity: item.quantity,
            status: 'requested' as const,
            createdAt: new Date().toISOString(),
          })),
        ],
      }
      orderStore.set(id, returned)
      return returned
    }
  })
  assert.ok(
    problems.includes(
      'createReturn threw: another owner returned items of the order'
    ),
    problems.join('\n')
  )
})

it('names a store config without shipping countries by its schema', async () => {
  const problems = await contract(
    (s) =>
      (s.storeConfigService.getStoreConfig = async () =>
        ({ projectCountries: ['US'] }) as never)
  )
  assert.ok(
    problems.some((p) => p.startsWith('getStoreConfig: shippingCountries')),
    problems.join('\n')
  )
})
