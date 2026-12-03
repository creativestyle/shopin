// The cart port contract against a real commercetools project. Not part of `npm run test`: run it with
// `npm run test:contract -w @integrations/commercetools-commerce`, the COMMERCETOOLS_* variables of .env exported, and
// the project set up as the integration's README says (the `shopin-cart` Type with `giftMessage`, two codes).
import { randomUUID } from 'node:crypto'
import { ConfigService } from '@nestjs/config'
import { describeCartPortContract } from '@core/contracts/testing/cart-port.contract'
import { ServerClientService } from '@integrations/commercetools-core'
import { CartService, cartFields } from '..'
import { ownerScopedClient } from '../client/owner-scoped-client'

const env = (name: string) => {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is not set: see the integration's README`)
  }
  return value
}

// What a developer adds to cart-fields.ts for the field the project's Type holds
Object.assign(cartFields, { writable: ['giftMessage'] })

const codes = env('COMMERCETOOLS_CONTRACT_DISCOUNT_CODES')
  .split(',')
  .map((code) => code.trim())
  .filter(Boolean)
if (codes.length !== 2) {
  throw new Error(
    'COMMERCETOOLS_CONTRACT_DISCOUNT_CODES needs two codes, comma-separated: see the integration README'
  )
}
const [first, second] = codes as [string, string]
const server = new ServerClientService(new ConfigService(process.env))

describeCartPortContract('commercetools', {
  // A guest of its own per test, served through the project API as for a sign-in outside commercetools
  service: () => {
    const client = ownerScopedClient(server.getClient(), {
      anonymousId: randomUUID(),
    })
    return new CartService({ getClient: async () => client } as never, server, {
      getCurrentLanguage: () =>
        process.env.COMMERCETOOLS_CONTRACT_LANGUAGE ?? 'en-US',
    } as never)
  },
  newCart: async (service) => {
    const { id } = await service.createCart()
    await service.addToCart(id, env('COMMERCETOOLS_CONTRACT_PRODUCT_ID'))
    return id
  },
  discountCodes: {
    valid: [first, second],
    invalid: `SHOPIN-NO-SUCH-CODE-${randomUUID()}`,
  },
  writableField: 'giftMessage',
})
