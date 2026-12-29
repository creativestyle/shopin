import type { CartResponse } from '@core/contracts/cart/cart'
import {
  draftProblems,
  initialDraft,
  nextDraftKey,
  toSplitRequest,
} from '../shipping-split-draft'

const ADDRESS = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  streetName: 'Main Street 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  email: 'ada@example.com',
}

const lines = [
  { id: 'a', quantity: 3 },
  { id: 'b', quantity: 1 },
]

function cart(overrides: Partial<CartResponse> = {}): CartResponse {
  return {
    id: 'cart-1',
    lineItems: lines.map(({ id, quantity }) => ({
      id,
      quantity,
      productId: `p-${id}`,
      name: id,
      price: { regularPriceInCents: 1000, currency: 'EUR' },
      total: { regularPriceInCents: 1000 * quantity, currency: 'EUR' },
    })),
    subtotal: { regularPriceInCents: 4000, currency: 'EUR' },
    grandTotal: { regularPriceInCents: 4000, currency: 'EUR' },
    currency: 'EUR',
    itemCount: 4,
    ...overrides,
  }
}

describe('shipping split draft', () => {
  it('starts with the cart address holding every item and an empty second address', () => {
    expect(initialDraft(cart({ shippingAddress: ADDRESS }), ['DE'])).toEqual([
      { key: 'address-1', address: ADDRESS, quantities: { a: 3, b: 1 } },
      { key: 'address-2', quantities: {} },
    ])
  })

  it('starts the first address from the billing address when the cart has no shipping address', () => {
    expect(
      initialDraft(cart({ billingAddress: ADDRESS }), ['DE'])[0]?.address
    ).toEqual(ADDRESS)
  })

  it('leaves the first address empty when the store does not ship to the billing country', () => {
    expect(
      initialDraft(cart({ billingAddress: ADDRESS }), ['US'])[0]?.address
    ).toBeUndefined()
  })

  it("starts from the cart's split when it has one", () => {
    const draft = initialDraft(
      cart({
        shippingSplit: [
          {
            key: 'home',
            address: ADDRESS,
            lines: [{ lineItemId: 'a', quantity: 2 }],
          },
        ],
      }),
      ['DE']
    )

    expect(draft).toEqual([
      { key: 'home', address: ADDRESS, quantities: { a: 2 } },
    ])
  })

  it('names what is missing: an address, items for an address, the quantity left of each line', () => {
    const problems = draftProblems(
      [
        { key: 'one', address: ADDRESS, quantities: { a: 2 } },
        { key: 'two', quantities: {} },
      ],
      lines
    )

    expect(problems).toEqual([
      { kind: 'noAddress', number: 2 },
      { kind: 'noItems', number: 2 },
      { kind: 'unassigned', lineItemId: 'a', count: 1 },
      { kind: 'unassigned', lineItemId: 'b', count: 1 },
    ])
  })

  it('names an address that lacks what a shipping address needs', () => {
    const withoutEmail: Partial<typeof ADDRESS> = { ...ADDRESS }
    delete withoutEmail.email

    expect(
      draftProblems(
        [
          { key: 'one', address: ADDRESS, quantities: { a: 2, b: 1 } },
          { key: 'two', address: withoutEmail, quantities: { a: 1 } },
        ],
        lines
      )
    ).toEqual([{ kind: 'incompleteAddress', number: 2 }])
  })

  it('names a line given out more often than the cart holds it', () => {
    expect(
      draftProblems(
        [
          { key: 'one', address: ADDRESS, quantities: { a: 3, b: 1 } },
          { key: 'two', address: ADDRESS, quantities: { a: 1 } },
        ],
        lines
      )
    ).toEqual([{ kind: 'overAssigned', lineItemId: 'a' }])
  })

  it('sends only the lines an address takes', () => {
    expect(
      toSplitRequest([
        { key: 'one', address: ADDRESS, quantities: { a: 2, b: 0 } },
        { key: 'two', address: ADDRESS, quantities: { a: 1, b: 1 } },
      ])
    ).toEqual({
      shipping: [
        {
          key: 'one',
          address: ADDRESS,
          lines: [{ lineItemId: 'a', quantity: 2 }],
        },
        {
          key: 'two',
          address: ADDRESS,
          lines: [
            { lineItemId: 'a', quantity: 1 },
            { lineItemId: 'b', quantity: 1 },
          ],
        },
      ],
    })
  })

  it('makes a key no address has', () => {
    expect(
      nextDraftKey([
        { key: 'address-1', quantities: {} },
        { key: 'address-3', quantities: {} },
      ])
    ).toBe('address-4')
  })
})
