// The paid-order port contract against a real commercetools project, run with the cart contract by `npm run
// test:contract -w @integrations/commercetools-commerce` (see the README). Each test's guest cart and its orders stay
// in the project.
import { randomUUID } from 'node:crypto'
import { before } from 'node:test'
import { ConfigService } from '@nestjs/config'
import { I18N_CONFIG } from '@config/constants'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import { resolveCountryFromLanguage } from '@core/i18n/language-tag-utils'
import { describePaidOrderPortContract } from '@core/contracts/testing/paid-order-port.contract'
import { ServerClientService } from '@integrations/commercetools-core'
import { CartPaymentService, CartService } from '..'
import { PaidOrderService } from '../services/paid-order.service'
import { ownerScopedClient } from '../client/owner-scoped-client'
import { attemptState, refundMark } from '../mappers/cart'
import { prepareContractProject } from './cart-port-contract-setup'
import { projectStores } from './fake-stores'

const language = I18N_CONFIG.defaultLocale
const languageProvider = { getCurrentLanguage: () => language } as never
const server = new ServerClientService(new ConfigService(process.env))
let productId = ''
let carts: CartService
let stores: Awaited<ReturnType<typeof projectStores>>

before(async () => {
  stores = await projectStores()
  const project = await prepareContractProject(server.getClient(), {
    codes: [],
    currency: resolveCurrencyFromLanguage(language),
    country: resolveCountryFromLanguage(language),
  })
  productId = project.productId
})

/** The commercetools Payment of the provider's payment, read by itself. */
const paymentOf = async (paymentId: string) =>
  (
    await server
      .getClient()
      .payments()
      .get({
        queryArgs: { where: `interfaceId=${JSON.stringify(paymentId)}` },
      })
      .execute()
  ).body.results[0]

describePaidOrderPortContract('commercetools', {
  // A guest of its own per test, served through the project API as for a sign-in outside commercetools
  services: async () => {
    const client = ownerScopedClient(server.getClient(), {
      anonymousId: randomUUID(),
    })
    const shopper = { getClient: async () => client } as never
    carts = new CartService(shopper, server, languageProvider, stores)
    return {
      cartPayment: new CartPaymentService(
        shopper,
        carts,
        languageProvider,
        server
      ),
      paidOrder: new PaidOrderService(server, languageProvider),
    }
  },
  newCart: async (cartPayment) => {
    const { id } = await carts.createCart()
    await carts.addToCart(id, productId)
    const cart = await cartPayment.setPaymentMethod(id, {
      paymentMethodId: 'invoice',
      provider: 'mock',
      paymentMethodName: 'Invoice',
    })
    return { cartId: id, total: cart.grandTotal }
  },
  addItem: async (cartId) =>
    (await carts.addToCart(cartId, productId)).grandTotal,
  removeCart: async (cartId) => {
    const carts = server.getClient().carts().withId({ ID: cartId })
    const { version } = (await carts.get().execute()).body
    await carts.delete({ queryArgs: { version } }).execute()
  },
  attemptState: async (paymentId) => {
    const payment = await paymentOf(paymentId)
    return payment && attemptState(payment)
  },
  refundRecorded: async (paymentId) =>
    refundMark(await paymentOf(paymentId))?.state === 'Success',
})
