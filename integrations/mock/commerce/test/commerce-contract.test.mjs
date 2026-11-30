/**
 * The mock commerce port passes the commerce contract suite every commerce integration runs
 * (`@core/integration-kit/testing`), built as the BFF builds it.
 */
import { test } from 'node:test'
import { PinoLogger } from 'nestjs-pino'
import { buildPort, commerceContract } from '@core/integration-kit/testing'
import descriptor from '../dist/shopin.js'

const silent = {
  setContext() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  trace() {},
}

for (const c of commerceContract(
  (as) =>
    buildPort(descriptor.mock().ports.commerce(), {
      ...as,
      providers: [{ provide: PinoLogger, useValue: silent }],
    }),
  {
    product: { slug: 'contract-shirt' },
    generatedCatalog: true,
    category: { slug: 'women' },
    // the mock keeps any field beside the cart
    cart: { fields: { giftMessage: 'contract' } },
    // MOCK_DISCOUNT_CODES
    discountCodes: ['SAVE10', 'SAVE5'],
    customers: true,
    orders: true,
  }
)) {
  test(c.name, c.run)
}
