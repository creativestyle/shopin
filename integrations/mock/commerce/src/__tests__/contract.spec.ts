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
  expect(await contract()).toEqual([])
})

// The suite itself: a write that answers a valid shape but does nothing is named
it.each<[string, (services: Services) => void]>([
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
])('names a %s that does nothing', async (method, sabotage) => {
  const problems = await contract(sabotage)
  expect(problems.some((p) => p.startsWith(`${method}`))).toBe(true)
})
