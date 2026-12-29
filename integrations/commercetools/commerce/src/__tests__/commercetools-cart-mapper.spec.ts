import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CartResponseSchema } from '@core/contracts/cart/cart'
import {
  CartApiResponseSchema,
  mapCartToResponse,
  mapDiscountCodes,
  type CartApiResponse,
} from '..'

const money = (centAmount: number) => ({
  centAmount,
  currencyCode: 'EUR',
  fractionDigits: 2,
})

type LineItem = NonNullable<CartApiResponse['lineItems']>[number]

function lineItem(overrides: Partial<LineItem> = {}): LineItem {
  return {
    id: 'li-1',
    productId: 'p-1',
    quantity: 2,
    price: { value: { ...money(1000), type: 'centPrecision' } },
    totalPrice: money(2000),
    ...overrides,
  }
}

describe('mapDiscountCodes', () => {
  it('marks only MatchesCart codes as applied and gives the others their reason', () => {
    assert.deepEqual(
      mapDiscountCodes([
        {
          discountCode: {
            typeId: 'discount-code',
            id: 'dc-1',
            obj: { code: 'SAVE10' },
          },
          state: 'MatchesCart',
        },
        {
          discountCode: {
            typeId: 'discount-code',
            id: 'dc-2',
            obj: { code: 'OLD' },
          },
          state: 'DoesNotMatchCart',
        },
      ]),
      [
        { id: 'dc-1', code: 'SAVE10', applied: true },
        { id: 'dc-2', code: 'OLD', applied: false, reason: 'notApplicable' },
      ]
    )
  })
})

describe('mapCartToResponse currency digits', () => {
  it("shows a JPY cart in the currency's own digits", () => {
    const yen = (centAmount: number) => ({
      centAmount,
      currencyCode: 'JPY',
      fractionDigits: 0,
    })
    const cart: CartApiResponse = {
      id: 'cart-1',
      version: 1,
      totalPrice: yen(2400),
      lineItems: [
        lineItem({
          price: { value: { ...yen(1200), type: 'centPrecision' } },
          totalPrice: yen(2400),
        }),
        // a highPrecision price's fractionDigits are those of its preciseAmount
        lineItem({
          id: 'li-2',
          price: {
            value: { ...yen(1200), type: 'highPrecision', fractionDigits: 4 },
          },
          totalPrice: yen(1200),
        }),
      ],
      shippingInfo: {
        shippingMethodName: 'Express',
        price: yen(500),
        shippingMethod: { typeId: 'shipping-method', id: 'sm-1' },
      },
      paymentInfo: {
        payments: [
          {
            typeId: 'payment',
            id: 'pay-1',
            obj: {
              version: 1,
              paymentMethodInfo: { method: 'invoice', paymentInterface: 'psp' },
              amountPlanned: yen(2400),
            },
          },
        ],
      },
    }

    const result = mapCartToResponse(cart, 'en-US')

    assert.deepEqual(result.grandTotal, {
      regularPriceInCents: 2400,
      currency: 'JPY',
      fractionDigits: 0,
    })
    assert.equal(result.subtotal.fractionDigits, 0)
    assert.equal(result.lineItems[0]?.price.fractionDigits, 0)
    assert.equal(result.lineItems[1]?.price.fractionDigits, 0)
    assert.equal(result.shippingInfo?.price.fractionDigits, 0)
    assert.equal(result.paymentInfo?.amount.fractionDigits, 0)
  })

  it('refuses a cart whose money has no fraction digits', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: { centAmount: 1200, currencyCode: 'JPY' },
    }

    assert.equal(CartApiResponseSchema.safeParse(cart).success, false)
  })
})

describe('mapCartToResponse lines and totals', () => {
  it('maps each line at its unit price and quantity, and sums them into the subtotal and item count', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      // Not the lines' sum, so the subtotal must come from the lines
      totalPrice: money(9999),
      lineItems: [
        lineItem(),
        lineItem({
          id: 'li-2',
          productId: 'p-2',
          quantity: 1,
          price: { value: { ...money(1500), type: 'centPrecision' } },
          totalPrice: money(1500),
        }),
      ],
    } as CartApiResponse

    const mapped = mapCartToResponse(cart, 'en-US')

    assert.deepEqual(
      mapped.lineItems.map(({ id, quantity, price }) => ({
        id,
        quantity,
        unit: price.regularPriceInCents,
      })),
      [
        { id: 'li-1', quantity: 2, unit: 1000 },
        { id: 'li-2', quantity: 1, unit: 1500 },
      ]
    )
    assert.equal(mapped.subtotal.regularPriceInCents, 3500)
    assert.equal(mapped.itemCount, 3)
  })
})

describe('mapCartToResponse quantity tiers', () => {
  const cent = (centAmount: number) => ({
    ...money(centAmount),
    type: 'centPrecision' as const,
  })
  const tiers = [
    { minimumQuantity: 10, value: cent(1650) },
    { minimumQuantity: 5, value: cent(1800) },
  ]
  /** Mapped from a cart with one line, whose total is the platform's; parsed, as the service does */
  const mapped = (
    quantity: number,
    total: number,
    price: LineItem['price'] = { value: cent(2000), tiers }
  ) =>
    mapCartToResponse(
      CartApiResponseSchema.parse({
        id: 'cart-1',
        version: 1,
        totalPrice: cent(total),
        lineItems: [lineItem({ quantity, price, totalPrice: cent(total) })],
      }),
      'en-US'
    )

  for (const [quantity, unit] of [
    [4, 2000],
    [5, 1800],
    [9, 1800],
    [10, 1650],
  ] as const) {
    it(`shows ${quantity} units at ${unit} each, adding up to the subtotal with no discount`, () => {
      const cart = mapped(quantity, quantity * unit)

      assert.deepEqual(cart.lineItems[0]?.price, {
        regularPriceInCents: unit,
        currency: 'EUR',
        fractionDigits: 2,
      })
      assert.equal(cart.subtotal.regularPriceInCents, quantity * unit)
      assert.equal(cart.grandTotal.regularPriceInCents, quantity * unit)
      assert.equal(cart.discountAmount, undefined)
    })
  }

  it('keeps the product discount at any quantity', () => {
    const cart = mapped(10, 16000, {
      value: cent(2000),
      discounted: { value: { centAmount: 1600 } },
      tiers,
    })

    assert.equal(cart.lineItems[0]?.price.regularPriceInCents, 2000)
    assert.equal(cart.lineItems[0]?.price.discountedPriceInCents, 1600)
    assert.equal(cart.subtotal.regularPriceInCents, 16000)
  })
})

describe('mapCartToResponse discounts', () => {
  it('reports line item cart discounts and keeps the subtotal undiscounted', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: money(1800),
      lineItems: [
        lineItem({
          totalPrice: money(1800),
          discountedPricePerQuantity: [
            {
              quantity: 2,
              discountedPrice: {
                includedDiscounts: [{ discountedAmount: money(100) }],
              },
            },
          ],
        }),
      ],
    } as CartApiResponse

    const result = mapCartToResponse(cart, 'en-US')

    assert.equal(result.subtotal.regularPriceInCents, 2000)
    assert.equal(result.discountAmount?.regularPriceInCents, 200)
    assert.equal(result.discountOnTotal, undefined)
    assert.equal(result.grandTotal.regularPriceInCents, 1800)
  })

  it('adds a total price discount on top of line item discounts', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: money(1300),
      discountOnTotalPrice: { discountedAmount: money(500) },
      lineItems: [
        lineItem({
          totalPrice: money(1800),
          discountedPricePerQuantity: [
            {
              quantity: 2,
              discountedPrice: {
                includedDiscounts: [{ discountedAmount: money(100) }],
              },
            },
          ],
        }),
      ],
    } as CartApiResponse

    const result = mapCartToResponse(cart, 'en-US')

    assert.equal(result.subtotal.regularPriceInCents, 2000)
    assert.equal(result.discountAmount?.regularPriceInCents, 700)
    assert.equal(result.discountOnTotal?.regularPriceInCents, 500)
  })

  it('counts a shipping discount and reports the full and the reduced shipping price', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: money(2000),
      lineItems: [lineItem()],
      shippingInfo: {
        shippingMethodName: 'Express',
        price: money(500),
        discountedPrice: { value: money(0) },
        shippingMethod: { typeId: 'shipping-method', id: 'sm-1' },
      },
    } as CartApiResponse

    const result = mapCartToResponse(cart, 'en-US')

    assert.equal(result.discountAmount?.regularPriceInCents, 500)
    assert.equal(result.shippingInfo?.price.regularPriceInCents, 500)
    assert.equal(result.shippingInfo?.price.discountedPriceInCents, 0)
    assert.equal(result.discountOnTotal, undefined)
    assert.equal(
      result.subtotal.regularPriceInCents -
        (result.discountAmount?.regularPriceInCents ?? 0) +
        (result.shippingInfo?.price.regularPriceInCents ?? 0),
      result.grandTotal.regularPriceInCents
    )
  })

  it('splits item, shipping and total discounts so each summary row adds up to the grand total', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: money(1700),
      discountOnTotalPrice: { discountedAmount: money(400) },
      lineItems: [
        lineItem({
          totalPrice: money(1800),
          discountedPricePerQuantity: [
            {
              quantity: 2,
              discountedPrice: {
                includedDiscounts: [{ discountedAmount: money(100) }],
              },
            },
          ],
        }),
      ],
      shippingInfo: {
        shippingMethodName: 'Express',
        price: money(500),
        discountedPrice: { value: money(300) },
        shippingMethod: { typeId: 'shipping-method', id: 'sm-1' },
      },
    } as CartApiResponse

    const result = mapCartToResponse(cart, 'en-US')
    const subtotal = result.subtotal.regularPriceInCents
    const discount = result.discountAmount?.regularPriceInCents ?? 0
    const onTotal = result.discountOnTotal?.regularPriceInCents ?? 0
    const shipping = result.shippingInfo?.price.regularPriceInCents ?? 0
    const reducedShipping =
      result.shippingInfo?.price.discountedPriceInCents ?? shipping
    const items = discount - onTotal - (shipping - reducedShipping)

    assert.equal(discount, 800)
    assert.equal(onTotal, 400)
    assert.equal(shipping, 500)
    assert.equal(reducedShipping, 300)
    assert.equal(items, 200)
    assert.equal(
      subtotal - items - onTotal + reducedShipping,
      result.grandTotal.regularPriceInCents
    )
    assert.equal(
      subtotal - discount + shipping,
      result.grandTotal.regularPriceInCents
    )
  })

  it('reports no discount when none applies', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: money(2000),
      lineItems: [lineItem()],
    } as CartApiResponse

    const result = mapCartToResponse(cart, 'en-US')

    assert.equal(result.discountAmount, undefined)
    assert.equal(result.discountOnTotal, undefined)
  })
})

describe('mapCartToResponse payment', () => {
  type Transaction = { type: string; state: string; interactionId?: string }

  function cartWithPayment(transactions?: Transaction[]) {
    return {
      id: 'cart-1',
      version: 3,
      totalPrice: money(2000),
      lineItems: [lineItem()],
      paymentInfo: {
        payments: [
          {
            typeId: 'payment' as const,
            id: 'pay-1',
            obj: {
              version: 2,
              paymentMethodInfo: {
                method: 'invoice',
                paymentInterface: 'mocked',
                name: { 'de-DE': 'Rechnung', 'en-US': 'Invoice' },
              },
              // Differs from the cart total, so the summary shows the payment's own amount
              amountPlanned: money(1900),
              transactions: transactions?.map((t, i) => ({
                id: `tx-${i}`,
                amount: money(2000),
                ...t,
              })),
            },
          },
        ],
      },
    }
  }

  const summary = (status: string) => ({
    method: 'invoice',
    provider: 'mocked',
    name: 'Rechnung',
    status,
    amount: {
      regularPriceInCents: 1900,
      currency: 'EUR',
      fractionDigits: 2,
    },
  })

  const withPaymentInfo = (
    paymentMethodInfo: Record<string, string>,
    expanded = true
  ) => {
    const base = cartWithPayment()
    const payment = base.paymentInfo.payments[0]!
    return {
      ...base,
      paymentInfo: {
        payments: [
          expanded
            ? { ...payment, obj: { ...payment.obj, paymentMethodInfo } }
            : { typeId: payment.typeId, id: payment.id, paymentMethodInfo },
        ],
      },
    }
  }

  it('maps the payment to a flat, neutral summary in the request language', () => {
    const response = mapCartToResponse(cartWithPayment(), 'de-DE')

    assert.deepEqual(
      CartResponseSchema.parse(response).paymentInfo,
      summary('pending')
    )
    assert.deepEqual(response.paymentInfo, summary('pending'))
  })

  it('shows the payment that paid over a later one, and else the latest', () => {
    const paidFirst = cartWithPayment([{ type: 'Charge', state: 'Success' }])
    const [first] = paidFirst.paymentInfo.payments
    const later = {
      ...first!,
      id: 'pay-2',
      obj: {
        ...first!.obj,
        transactions: undefined,
        paymentMethodInfo: { method: 'card', paymentInterface: 'mocked' },
      },
    }
    const marked = cartWithPayment([
      { type: 'Charge', state: 'Success' },
      { type: 'Refund', state: 'Initial', interactionId: 'psp-1' },
    ]).paymentInfo.payments[0]!
    const refunded = { ...marked, obj: { ...marked.obj, interfaceId: 'psp-1' } }
    const shown = (payments: object[]) =>
      mapCartToResponse(
        { ...paidFirst, paymentInfo: { payments } } as never,
        'de-DE'
      ).paymentInfo

    assert.partialDeepStrictEqual(shown([first!, later]), {
      method: 'invoice',
      status: 'paid',
    })
    assert.partialDeepStrictEqual(shown([refunded, later]), {
      method: 'card',
      status: 'pending',
    })
  })

  it('is paid only once a charge succeeded', () => {
    const response = mapCartToResponse(
      cartWithPayment([
        { type: 'Authorization', state: 'Success' },
        { type: 'Charge', state: 'Success' },
      ]),
      'de-DE'
    )

    assert.equal(response.paymentInfo?.status, 'paid')
  })

  it('stays pending when the money is only authorized', () => {
    const response = mapCartToResponse(
      cartWithPayment([{ type: 'Authorization', state: 'Success' }]),
      'de-DE'
    )

    assert.equal(response.paymentInfo?.status, 'pending')
  })

  it('is failed when a transaction failed and no charge succeeded', () => {
    const response = mapCartToResponse(
      cartWithPayment([{ type: 'Charge', state: 'Failure' }]),
      'de-DE'
    )

    assert.equal(response.paymentInfo?.status, 'failed')
  })

  it('stays pending when a charge failed after the money was authorized', () => {
    const response = mapCartToResponse(
      cartWithPayment([
        { type: 'Authorization', state: 'Success' },
        { type: 'Charge', state: 'Failure' },
      ]),
      'de-DE'
    )

    assert.equal(response.paymentInfo?.status, 'pending')
  })

  it('goes by the latest attempt: a retry after a decline is pending again', () => {
    const response = mapCartToResponse(
      cartWithPayment([
        { type: 'Authorization', state: 'Failure' },
        { type: 'Authorization', state: 'Success' },
      ]),
      'de-DE'
    )

    assert.equal(response.paymentInfo?.status, 'pending')
  })

  it('falls back to the cart total when the payment is not expanded', () => {
    const response = mapCartToResponse(
      withPaymentInfo({ method: 'invoice', paymentInterface: 'mocked' }, false),
      'de-DE'
    )

    assert.deepEqual(response.paymentInfo, {
      method: 'invoice',
      provider: 'mocked',
      // the mapper sets name, undefined when the payment carries none
      name: undefined,
      status: 'pending',
      amount: { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 },
    })
  })

  for (const [field, info] of [
    ['method', { paymentInterface: 'mocked' }],
    ['provider', { method: 'invoice' }],
  ] as const) {
    it(`has no payment info when the payment has no ${field}`, () => {
      const response = mapCartToResponse(withPaymentInfo(info), 'de-DE')

      assert.equal(response.paymentInfo, undefined)
    })
  }

  it('reads a name stored under the storefront’s URL prefix in the request language', () => {
    const response = mapCartToResponse(
      withPaymentInfo({
        method: 'invoice',
        paymentInterface: 'mocked',
        name: { de: 'Rechnung', en: 'Invoice' },
      } as never),
      'en-US'
    )

    assert.equal(response.paymentInfo?.name, 'Invoice')
  })

  it('has no payment info when the cart has no payment', () => {
    const response = mapCartToResponse(
      { ...cartWithPayment(), paymentInfo: undefined },
      'de-DE'
    )

    assert.equal(response.paymentInfo, undefined)
  })
})

describe('mapCartToResponse gift lines', () => {
  it('marks a line a cart discount added as a gift, and only that one', () => {
    const cart = {
      id: 'cart-1',
      version: 1,
      totalPrice: money(2000),
      lineItems: [
        lineItem({ lineItemMode: 'Standard' }),
        lineItem({
          id: 'li-gift',
          quantity: 1,
          lineItemMode: 'GiftLineItem',
          totalPrice: money(0),
        }),
      ],
    } as CartApiResponse

    const mapped = mapCartToResponse(cart, 'en-US')
    const { lineItems } = mapped

    assert.deepEqual(
      lineItems.map(({ id, isGift }) => ({ id, isGift })),
      [
        { id: 'li-1', isGift: undefined },
        { id: 'li-gift', isGift: true },
      ]
    )
    assert.equal(CartResponseSchema.safeParse(mapped).success, true)
  })
})
