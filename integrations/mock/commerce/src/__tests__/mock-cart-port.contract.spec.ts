import {
  describeCartPortContract,
  type CartPortContractSetup,
} from '@core/contracts/testing/cart-port.contract'
import { createCartService } from './create-cart-service'

const setup: CartPortContractSetup = {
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
}

describeCartPortContract('mock', setup)

// Codes off shipping and the total; only the shipping money-fields case has a delivery method for SHIP2 to reduce
// The cap case can't fail here (5.00 off a 10.00 cart): mock-discount-codes.spec.ts "caps ORDER5 at the subtotal and shipping" covers it
describeCartPortContract('mock, shipping and total codes', {
  ...setup,
  discountCodes: { ...setup.discountCodes, valid: ['SHIP2', 'ORDER5'] },
})

// A platform may give a discount no name: the suite passes, and the amount still counts
describeCartPortContract('mock, discounts without a name', {
  ...setup,
  service: () => {
    const service = createCartService()
    const addDiscountCode = service.addDiscountCode.bind(service)
    service.addDiscountCode = async (...args) => {
      const cart = await addDiscountCode(...args)
      return {
        ...cart,
        discounts: cart.discounts?.map((d) => ({ ...d, name: undefined })),
      }
    }
    return service
  },
})
