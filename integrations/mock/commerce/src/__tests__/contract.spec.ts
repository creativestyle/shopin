import assert from 'node:assert/strict'
import { it } from 'node:test'
import { Global, Module } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { PinoLogger } from 'nestjs-pino'
import { COMMERCE_SESSION_TOKEN } from '@config/constants'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { CommerceOwner } from '@core/contracts/core/request-providers'
import type { Port } from '@core/integration-kit'
import { commerceContract } from '@core/integration-kit/testing'
import { MockApiModule, integration } from '..'

let owner: CommerceOwner | undefined
const silent = () => undefined

/** What the BFF provides every integration: the request's language, the session's owner and a logger */
@Global()
@Module({
  providers: [
    {
      provide: LANGUAGE_TOKEN,
      useValue: { getCurrentLanguage: () => 'en-US' },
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

async function contract(sabotage?: (services: Services) => void) {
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
  })
}

it('holds the commerce contract', async () => {
  assert.deepEqual(await contract(), [])
})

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
          slug,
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

// The suite itself: a write that answers a valid shape but does nothing is named
const sabotages: [string, (services: Services) => void][] = [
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
  ],
  [
    'getProduct',
    (s) => {
      // a product without a name
      const products = s.productService
      const { getProduct } = products
      products.getProduct = async (slug) => {
        const found = await getProduct.call(products, slug)
        return { ...found, product: { ...found.product, name: '' } }
      }
    },
  ],
  [
    'getProduct',
    (s) => {
      // a product without an id
      const products = s.productService
      const { getProduct } = products
      products.getProduct = async (slug) => {
        const found = await getProduct.call(products, slug)
        return { ...found, product: { ...found.product, id: '' } }
      }
    },
  ],
  // the answer a failed store read leaves (no country), and a store country the project does not list
  ...[[], ['XX']].map((shippingCountries): [string, (s: Services) => void] => [
    'getStoreConfig',
    (s) =>
      (s.storeConfigService.getStoreConfig = async () => ({
        shippingCountries,
        projectCountries: ['US'],
      })),
  ]),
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
    'addDiscountCode',
    (s) => (s.cartService.addDiscountCode = (id) => s.cartService.getCart(id)),
  ],
  [
    'changeCustomerEmail',
    (s) =>
      (s.customerService.changeCustomerEmail = async () => {
        throw new TypeError('a bug, not a refusal')
      }),
  ],
  [
    'changeCustomerEmail',
    (s) =>
      (s.customerService.changeCustomerEmail = () =>
        s.customerService.getCurrentCustomer()),
  ],
  [
    'getOrder',
    (s) => {
      // hands any caller the order last created, whoever owns it
      const { createOrder } = s.orderService
      let last: Awaited<ReturnType<typeof createOrder>>
      s.orderService.createOrder = async (request) =>
        (last = await createOrder.call(s.orderService, request))
      s.orderService.getOrder = async () => last
    },
  ],
  [
    'getOrder',
    (s) => {
      // refuses guests, hands any signed-in customer the order last created
      const { createOrder, getOrder } = s.orderService
      let last: Awaited<ReturnType<typeof createOrder>>
      s.orderService.createOrder = async (request) =>
        (last = await createOrder.call(s.orderService, request))
      s.orderService.getOrder = async (id) =>
        owner && 'customerId' in owner
          ? last
          : getOrder.call(s.orderService, id)
    },
  ],
]
for (const [method, sabotage] of sabotages) {
  it(`names a ${method} that does nothing or the wrong thing`, async () => {
    const problems = await contract(sabotage)
    assert.ok(
      problems.some(
        (p) => p.startsWith(`${method}:`) || p.startsWith(`${method} threw`)
      ),
      problems.join('\n')
    )
  })
}
