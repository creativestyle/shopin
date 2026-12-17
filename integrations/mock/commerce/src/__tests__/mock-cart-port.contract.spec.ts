import { describeCartPortContract } from '@core/contracts/testing/cart-port.contract'
import { createCartService } from './create-cart-service'

describeCartPortContract('mock', {
  service: createCartService,
  newCart: async (service) => (await service.createCart()).id,
  discountCodes: {
    valid: ['SAVE10', 'SAVE5'],
    invalid: 'NOPE',
    notYetValid: 'NOTYET',
  },
  writableField: 'giftMessage',
  product: () => ({ productId: 'mock-product', variantId: '1' }),
})
