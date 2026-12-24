import type { CartResponse } from '@core/contracts/cart/cart'
import { isStepComplete } from '../checkout-step-validation'

const price = { regularPriceInCents: 300, currency: 'EUR' }
const method = {
  shippingMethodId: 'express',
  shippingMethodName: 'Express',
  price,
}

/** A cart of one line of 3 split over two addresses. */
function splitCart(home: number, withMethods: boolean): CartResponse {
  return {
    id: 'cart-1',
    lineItems: [
      {
        id: 'a',
        productId: 'p-1',
        quantity: 3,
        name: 'Shirt',
        price,
        total: price,
      },
    ],
    subtotal: price,
    grandTotal: price,
    currency: 'EUR',
    itemCount: 3,
    shippingAddress: { city: 'Berlin' },
    shippingSplit: [
      {
        key: 'home',
        address: { city: 'Berlin' },
        lines: [{ lineItemId: 'a', quantity: home }],
        ...(withMethods && { shippingInfo: method }),
      },
      {
        key: 'gift',
        address: { city: 'Hamburg' },
        lines: [{ lineItemId: 'a', quantity: 1 }],
        ...(withMethods && { shippingInfo: method }),
      },
    ],
  }
}

describe('checkout steps of a split cart', () => {
  it('has its shipping address once every item has an address', () => {
    expect(isStepComplete('shipping', splitCart(2, false))).toBe(true)
    expect(isStepComplete('shipping', splitCart(1, false))).toBe(false)
  })

  it('has its delivery method once every address has one', () => {
    expect(isStepComplete('deliveryMethod', splitCart(2, false))).toBe(false)
    expect(isStepComplete('deliveryMethod', splitCart(2, true))).toBe(true)
    expect(isStepComplete('deliveryMethod', splitCart(1, true))).toBe(false)
  })

  it('has no shipping address while an address receives no items', () => {
    const cart = splitCart(2, true)
    const emptied = {
      ...cart,
      lineItems: cart.lineItems.map((l) => ({ ...l, quantity: 2 })),
      shippingSplit: cart.shippingSplit?.map((s) =>
        s.key === 'gift' ? { ...s, lines: [] } : s
      ),
    }

    expect(isStepComplete('shipping', emptied)).toBe(false)
  })
})
