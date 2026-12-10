import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import { planReorder } from '../reorder-planner'

const line = (name: string, variantId?: string, quantity = 1) => ({
  productId: `product-${name}`,
  variantId,
  quantity,
  name,
})

describe('planReorder', () => {
  it('adds every still-sold line with its variant and quantity', () => {
    const plan = planReorder(
      [line('Shirt', '2', 3), line('Socks', undefined, 1)],
      [{ sold: true }, { sold: true, availableQuantity: 8 }]
    )

    expect(plan).toEqual({
      toAdd: [
        { ...line('Shirt', '2', 3), index: 0 },
        { ...line('Socks', undefined, 1), index: 1 },
      ],
      leftOut: [],
    })
  })

  it('reports a line no longer sold, and one sold out where stock is tracked, by name', () => {
    const plan = planReorder(
      [line('Gone', '1'), line('Sold out', '2', 2), line('Shirt', '3', 2)],
      [
        { sold: false },
        { sold: true, availableQuantity: 0 },
        { sold: true, availableQuantity: 1 },
      ]
    )

    expect(plan).toEqual({
      toAdd: [{ ...line('Shirt', '3', 2), index: 2 }],
      leftOut: [
        { name: 'Gone', reason: 'not-sold', index: 0 },
        { name: 'Sold out', reason: 'out-of-stock', index: 1 },
      ],
    })
  })

  it('reports a line not sold when a sold-out variant is also no longer sold', () => {
    const plan = planReorder(
      [line('Gone', '1')],
      [{ sold: false, availableQuantity: 0 }]
    )

    expect(plan.leftOut).toEqual([
      { name: 'Gone', reason: 'not-sold', index: 0 },
    ])
  })

  it('adds a line above what one cart line takes in part, and reports it', () => {
    const plan = planReorder(
      [line('Shirt', '1', CART_LINE_ITEM_MAX_QUANTITY + 51)],
      [{ sold: true }]
    )

    expect(plan).toEqual({
      toAdd: [{ ...line('Shirt', '1', CART_LINE_ITEM_MAX_QUANTITY), index: 0 }],
      leftOut: [{ name: 'Shirt', reason: 'quantity-limit', index: 0 }],
    })
  })

  it('skips a gift line silently: the discount adds it again if it still applies', () => {
    const plan = planReorder(
      [{ ...line('Gift', '1'), isGift: true }, line('Shirt', '2')],
      [{ sold: true }, { sold: true }]
    )

    expect(plan).toEqual({
      toAdd: [{ ...line('Shirt', '2'), index: 1 }],
      leftOut: [],
    })
  })

  it('adds a line in part to what its cart line still takes, counting the cart, and reports it', () => {
    const plan = planReorder(
      [line('Shirt', '1', 60)],
      [{ sold: true }],
      [line('Shirt', '1', 60)]
    )

    expect(plan).toEqual({
      toAdd: [
        { ...line('Shirt', '1', CART_LINE_ITEM_MAX_QUANTITY - 60), index: 0 },
      ],
      leftOut: [{ name: 'Shirt', reason: 'quantity-limit', index: 0 }],
    })
  })

  it('reports no limit for a line that fits exactly', () => {
    const plan = planReorder(
      [line('Shirt', '1', 39)],
      [{ sold: true }],
      [line('Shirt', '1', 60)]
    )

    expect(plan).toEqual({
      toAdd: [{ ...line('Shirt', '1', 39), index: 0 }],
      leftOut: [],
    })
  })

  it("counts every cart line of the variant, but no other variant's and no gift's", () => {
    const plan = planReorder(
      [line('Shirt', '1', 10)],
      [{ sold: true }],
      [
        line('Shirt', '1', 40),
        line('Shirt', '1', 50),
        line('Shirt', '2', 90),
        { ...line('Shirt', '1', 5), isGift: true },
      ]
    )

    expect(plan).toEqual({
      toAdd: [{ ...line('Shirt', '1', 9), index: 0 }],
      leftOut: [{ name: 'Shirt', reason: 'quantity-limit', index: 0 }],
    })
  })

  it("counts the order's earlier lines of the same variant", () => {
    const plan = planReorder(
      [line('Shirt', '1', 60), line('Shirt', '1', 60), line('Shirt', '1', 1)],
      [{ sold: true }, { sold: true }, { sold: true }]
    )

    expect(plan).toEqual({
      toAdd: [
        { ...line('Shirt', '1', 60), index: 0 },
        { ...line('Shirt', '1', CART_LINE_ITEM_MAX_QUANTITY - 60), index: 1 },
      ],
      leftOut: [
        { name: 'Shirt', reason: 'quantity-limit', index: 1 },
        { name: 'Shirt', reason: 'quantity-limit', index: 2 },
      ],
    })
  })

  it('leaves a line out for its quantity limit when its cart line is full', () => {
    const plan = planReorder(
      [line('Shirt', '1', 2), line('Socks', '1', 1)],
      [{ sold: true }, { sold: true }],
      [line('Shirt', '1', CART_LINE_ITEM_MAX_QUANTITY)]
    )

    expect(plan).toEqual({
      toAdd: [{ ...line('Socks', '1', 1), index: 1 }],
      leftOut: [{ name: 'Shirt', reason: 'quantity-limit', index: 0 }],
    })
  })

  it('keeps the quantity ordered even above the stock left', () => {
    const plan = planReorder(
      [line('Shirt', '1', 5)],
      [{ sold: true, availableQuantity: 2 }]
    )

    expect(plan.toAdd).toEqual([{ ...line('Shirt', '1', 5), index: 0 }])
  })

  it('reports a line the status list does not cover as not sold', () => {
    const plan = planReorder([line('Shirt', '1')], [])

    expect(plan).toEqual({
      toAdd: [],
      leftOut: [{ name: 'Shirt', reason: 'not-sold', index: 0 }],
    })
  })

  it('plans nothing for an order without lines', () => {
    expect(planReorder([], [])).toEqual({ toAdd: [], leftOut: [] })
  })
})
