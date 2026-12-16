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
})
