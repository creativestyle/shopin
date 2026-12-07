import { mock } from 'node:test'
import { describeCartPortContract } from '@core/contracts/testing/cart-port.contract'
import { CartService } from '..'

describeCartPortContract('mock', {
  service: () =>
    new CartService(
      { getCurrentLanguage: () => 'en-US' } as never,
      { setContext: mock.fn(), warn: mock.fn() } as never,
      { getOwner: async () => undefined } as never
    ),
  newCart: async (service) => (await service.createCart()).id,
  discountCodes: { valid: ['SAVE10', 'SAVE5'], invalid: 'NOPE' },
  writableField: 'giftMessage',
})
