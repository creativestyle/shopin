import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CartResponseSchema } from '@core/contracts/cart/cart'
import {
  CartApiResponseSchema,
  mapCartToResponse,
  mapDiscountCodes,
  type CartApiResponse,
} from '..'
import { DISCOUNT_EXPAND } from '../schemas/cart'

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

/** A discount's part of a price, its CartDiscount not expanded. */
const off = (id: string, cents: number) => ({
  discount: { typeId: 'cart-discount', id },
  discountedAmount: money(cents),
})
const perUnit = (quantity: number, ...includedDiscounts: object[]) =>
  ({ quantity, discountedPrice: { includedDiscounts } }) as never

/** The cart as the services map it: parsed first, so a field the schema drops is missing here too. */
const mapped = (cart: object, language = 'en-US') =>
  mapCartToResponse(
    CartApiResponseSchema.parse({
      ...{ id: 'cart-1', version: 1, totalPrice: money(2000) },
      ...cart,
    }),
    language
  )

describe('mapCartToResponse line totals', () => {
  const price = { value: { ...money(1000), type: 'centPrecision' as const } }
  const onSale = { ...price, discounted: { value: money(800) } }
  // 9.995 a unit, so centAmount is a rounded 10.00
  const precise = {
    value: {
      ...{ ...money(1000), type: 'highPrecision' as const },
      ...{ preciseAmount: 9995, fractionDigits: 3 },
    },
  }
  const discountedPricePerQuantity = [perUnit(2, off('cd-1', 100))]
  // 8.50 from two units on, and 8.495 from the highPrecision price
  const tier = {
    minimumQuantity: 2,
    value: { ...price.value, centAmount: 850 },
  }
  const tiered = { ...price, tiers: [tier] }
  const preciseTier = {
    minimumQuantity: 2,
    value: { ...precise.value, centAmount: 850, preciseAmount: 8495 },
  }
  const preciseTiered = { ...precise, tiers: [preciseTier] }

  // Two units at 10.00 each
  for (const [name, item, total] of [
    ['no discount', { totalPrice: money(2000) }, [2000, undefined]],
    [
      'a cart discount',
      { totalPrice: money(1800), discountedPricePerQuantity },
      [2000, 1800],
    ],
    ['a sale price', { price: onSale, totalPrice: money(1600) }, [2000, 1600]],
    [
      'a cart discount on a sale price',
      { price: onSale, totalPrice: money(1400), discountedPricePerQuantity },
      [2000, 1400],
    ],
    [
      'a tier price',
      { price: tiered, totalPrice: money(1700) },
      [1700, undefined],
    ],
    [
      'a cart discount on a tier price',
      { price: tiered, totalPrice: money(1500), discountedPricePerQuantity },
      [1700, 1500],
    ],
    ['a free line', { totalPrice: money(0) }, [2000, 0]],
    [
      'only the rounding of a highPrecision unit price',
      { price: precise, totalPrice: money(1999) },
      [1999, undefined],
    ],
    [
      'a cart discount on a highPrecision unit price',
      { price: precise, totalPrice: money(1799), discountedPricePerQuantity },
      [1999, 1799],
    ],
    [
      'a tier price on a highPrecision unit price',
      { price: preciseTiered, totalPrice: money(1699) },
      [1699, undefined],
    ],
  ] as [string, Partial<LineItem>, unknown[]][]) {
    it(`takes the platform's total: ${name}`, () => {
      const [line] = mapped({ lineItems: [lineItem(item)] }).lineItems

      assert.deepEqual(
        [line?.total.regularPriceInCents, line?.total.discountedPriceInCents],
        total
      )
    })
  }

  // Each amount has six digits, as 0.012345
  for (const [preciseAmount, quantity, priceRoundingMode, cents] of [
    [12345, 12500, undefined, 15431],
    [5000, 1, undefined, 0],
    [15000, 1, undefined, 2],
    [15001, 1, 'HalfDown', 2],
    [5000, 1, 'HalfUp', 1],
    [15000, 1, 'HalfDown', 1],
  ] as const) {
    it(`rounds ${quantity} x ${preciseAmount} once to ${cents} cents, ${priceRoundingMode ?? 'HalfEven by default'}`, () => {
      const value = {
        ...{ ...money(1), type: 'highPrecision' as const },
        ...{ preciseAmount, fractionDigits: 6 },
      }
      const item = { price: { value }, quantity, totalPrice: money(0) }
      const [line] = mapped({
        priceRoundingMode,
        lineItems: [lineItem(item)],
      }).lineItems

      assert.equal(line?.total.regularPriceInCents, cents)
    })
  }

  it('shows the price of the discount that won where product and cart discounts compete', () => {
    const line = (item: Partial<LineItem>, chosenDiscountType?: string) => {
      const [won] = mapped({
        discountTypeCombination: { type: 'BestDeal', chosenDiscountType },
        lineItems: [lineItem({ price: onSale, ...item })],
      }).lineItems
      return [won?.price, won?.total].map((p) => p?.discountedPriceInCents)
    }
    const both = { totalPrice: money(1400), discountedPricePerQuantity }
    const sold = { totalPrice: money(1600) }

    assert.deepEqual(line(both, 'CartDiscount'), [undefined, 1400])
    // A line no cart discount matches keeps its sale price, as one where the two add up
    assert.deepEqual(line(sold, 'CartDiscount'), [800, 1600])
    assert.deepEqual(line(sold, 'ProductDiscount'), [800, 1600])
    assert.deepEqual(line(both), [800, 1400])
  })
})

describe('mapCartToResponse discount names', () => {
  type Json = { [key: string]: Json & Json[] }
  const at = (node: Json | undefined, [key, ...rest]: string[]): Json[] => {
    if (!node || !key) {
      return node ? [node] : []
    }
    const next = node[key.replace('[*]', '')]
    return (key.endsWith('[*]') ? (next ?? []) : [next]).flatMap((n) =>
      at(n, rest)
    )
  }
  /** As commercetools: only a reference at an expanded path gets its discount. */
  const expanded = (cart: object, name: (id: string) => unknown) => {
    const copy = structuredClone(cart) as Json
    DISCOUNT_EXPAND.flatMap((path) => at(copy, path.split('.'))).forEach(
      (ref) => Object.assign(ref, { obj: { name: name(String(ref.id)) } })
    )
    return copy
  }
  const shippingInfo = (...includedDiscounts: object[]) => ({
    shippingMethodName: 'Express',
    price: money(500),
    discountedPrice: { value: money(300), includedDiscounts },
  })
  const discountsOf = (cart: object, language?: string) =>
    mapped(cart, language).discounts?.map(({ id, name, target, amount }) => [
      ...[id, name, target, amount.regularPriceInCents],
    ])

  it('names item, shipping and total discounts with all each took off, the subtotal undiscounted', () => {
    const cart = expanded(
      {
        lineItems: [
          lineItem({
            totalPrice: money(1750),
            // 1.00 off both units, another 0.50 off one of them
            discountedPricePerQuantity: [
              perUnit(1, off('A', 100)),
              perUnit(1, off('A', 100), off('B', 50)),
            ],
          }),
          lineItem({
            totalPrice: money(1800),
            discountedPricePerQuantity: [perUnit(2, off('A', 100))],
          }),
        ],
        shippingInfo: shippingInfo(off('C', 200)),
        discountOnTotalPrice: {
          discountedAmount: money(250),
          includedDiscounts: [off('D', 250)],
        },
      },
      (id) => ({ 'en-US': `Offer ${id}` })
    )

    assert.deepEqual(discountsOf(cart), [
      ['A', 'Offer A', 'items', 400],
      ['B', 'Offer B', 'items', 50],
      ['C', 'Offer C', 'shipping', 200],
      ['D', 'Offer D', 'total', 250],
    ])
    const { subtotal, discountAmount } = mapped(cart)
    assert.equal(subtotal.regularPriceInCents, 4000)
    assert.equal(discountAmount?.regularPriceInCents, 400 + 50 + 200 + 250)
  })

  it('counts a discount below a cent a unit, rounded once for all units', () => {
    const precise = (preciseAmount: number, centAmount: number) => ({
      ...{ ...money(centAmount), type: 'highPrecision' as const },
      ...{ preciseAmount, fractionDigits: 6 },
    })
    const share = { ...off('A', 0), discountedAmount: precise(1234, 0) }
    const cart = expanded(
      {
        lineItems: [
          lineItem({
            quantity: 12500,
            price: { value: precise(12345, 1) },
            totalPrice: money(13889),
            discountedPricePerQuantity: [perUnit(12500, share)],
          }),
        ],
      },
      () => ({ 'en-US': 'Bulk offer' })
    )

    assert.deepEqual(discountsOf(cart), [['A', 'Bulk offer', 'items', 1542]])
    const { lineItems, subtotal, discountAmount } = mapped(cart)
    assert.equal(lineItems[0]?.total.regularPriceInCents, 15431)
    assert.equal(subtotal.regularPriceInCents, 15431)
    assert.equal(discountAmount?.regularPriceInCents, 1542)
    // 15.425 is a tie: the cart's own mode decides
    const halfUp = { ...cart, priceRoundingMode: 'HalfUp' }
    assert.equal(mapped(halfUp).discountAmount?.regularPriceInCents, 1543)
    assert.equal(discountsOf(halfUp)?.[0]?.[3], 1543)
  })

  it("adds one shipping discount up over a split cart's methods, in the request's language or else another", () => {
    const split = {
      shippingMode: 'Multiple',
      shipping: ['home', 'gift'].map((shippingKey) => ({
        shippingKey,
        shippingAddress: {},
        shippingInfo: shippingInfo(off('C', 200)),
      })),
    }
    const names = { 'en-US': 'Sale', 'de-DE': 'Rabatt' }

    assert.deepEqual(
      discountsOf(
        expanded(split, () => names),
        'de-DE'
      ),
      [['C', 'Rabatt', 'shipping', 400]]
    )
    assert.deepEqual(discountsOf(expanded(split, () => ({ fr: 'Soldes' }))), [
      ['C', 'Soldes', 'shipping', 400],
    ])
  })

  it('keeps the amount without a name when the discount is not expanded or its name cannot be read', () => {
    const cart = { shippingInfo: shippingInfo(off('C', 200)) }
    const unnamed = [['C', undefined, 'shipping', 200]]

    assert.deepEqual(discountsOf(cart), unnamed)
    assert.deepEqual(discountsOf(expanded(cart, () => undefined)), unnamed)
    assert.deepEqual(discountsOf(expanded(cart, () => 'no language')), unnamed)
    assert.equal(mapped(cart).discountAmount?.regularPriceInCents, 200)
  })

  it('lists no discount that takes nothing off', () => {
    const cart = { shippingInfo: shippingInfo(off('C', 0)) }

    assert.equal(mapped(cart).discounts, undefined)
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
