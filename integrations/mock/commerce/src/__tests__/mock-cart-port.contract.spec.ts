import { describeCartPortContract } from '@core/contracts/testing/cart-port.contract'
import { createCartService } from './create-cart-service'

describeCartPortContract('mock', {
  service: createCartService,
  // One item at 10.00, below the two codes together
  newCart: async (service) => {
    const { id } = await service.createCart()
    await service.addToCart(id, 'p-1')
    return id
  },
  discountCodes: {
    valid: ['SAVE10', 'SAVE5'],
    invalid: 'NOPE',
    notYetValid: 'NOTYET',
  },
  writableField: 'giftMessage',
  shippingAddress: {
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    streetName: 'Main Street',
    streetNumber: '1',
    postalCode: '10001',
    city: 'New York',
    country: 'US',
  },
  product: () => ({ productId: 'mock-product', variantId: '1' }),
  splits: true,
})
