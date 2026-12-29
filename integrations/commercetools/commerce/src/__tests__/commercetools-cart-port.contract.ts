// The cart port contract against a real commercetools project. Not part of `npm run test`: run it with
// `npm run test:contract -w @integrations/commercetools-commerce`, the COMMERCETOOLS_* variables of .env exported. The
// product and the cart Type are found in the project; the discount codes are created and deleted (see the README).
import { randomUUID } from 'node:crypto'
import { after, before } from 'node:test'
import { ConfigService } from '@nestjs/config'
import { I18N_CONFIG } from '@config/constants'
import { resolveCurrencyFromLanguage } from '@core/i18n/currency-utils'
import { resolveCountryFromLanguage } from '@core/i18n/language-tag-utils'
import { describeCartPortContract } from '@core/contracts/testing/cart-port.contract'
import {
  CART_WRITABLE_FIELDS,
  ServerClientService,
} from '@integrations/commercetools-core'
import { CartService } from '..'
import { ownerScopedClient } from '../client/owner-scoped-client'
import { prepareContractProject } from './cart-port-contract-setup'
import { projectStores } from './fake-stores'

// What a developer adds to CART_WRITABLE_FIELDS for the field the project's Type holds
const writable = CART_WRITABLE_FIELDS as string[]
const declared = [...writable]
writable.push('giftMessage')

const language = I18N_CONFIG.defaultLocale
const run = randomUUID().slice(0, 8).toUpperCase()
const codes: [string, string] = [
  `SHOPIN-CONTRACT-${run}-A`,
  `SHOPIN-CONTRACT-${run}-B`,
]
const notYetValid = `SHOPIN-CONTRACT-${run}-LATER`
const server = new ServerClientService(new ConfigService(process.env))
let project: Awaited<ReturnType<typeof prepareContractProject>> | undefined
let stores: Awaited<ReturnType<typeof projectStores>>

before(async () => {
  stores = await projectStores()
  project = await prepareContractProject(server.getClient(), {
    codes,
    notYetValid,
    currency: resolveCurrencyFromLanguage(language),
    country: resolveCountryFromLanguage(language),
  })
})
after(async () => {
  writable.splice(0, writable.length, ...declared)
  await project?.cleanUp()
})

describeCartPortContract('commercetools', {
  // A guest of its own per test, served through the project API as for a sign-in outside commercetools
  service: () => {
    const client = ownerScopedClient(server.getClient(), {
      anonymousId: randomUUID(),
    })
    // The project's own Stores, read as without a channel: the lines are priced as the product found has them
    return new CartService(
      { getClient: async () => client } as never,
      server,
      { getCurrentLanguage: () => language } as never,
      stores,
      // The integration's default: the split runs against the project, its shipping writes by the server client
      { mode: 'Multiple' }
    )
  },
  newCart: async (service) => {
    const { id } = await service.createCart()
    await service.addToCart(id, project!.productId)
    return id
  },
  discountCodes: {
    valid: codes,
    invalid: `SHOPIN-NO-SUCH-CODE-${randomUUID()}`,
    notYetValid,
  },
  writableField: 'giftMessage',
  shippingAddress: {
    email: 'contract@example.com',
    firstName: 'Contract',
    lastName: 'Test',
    streetName: 'Main Street',
    streetNumber: '1',
    postalCode: '10115',
    city: 'Berlin',
    country: resolveCountryFromLanguage(language),
  },
  product: () => ({ productId: project!.productId }),
  splits: true,
})
