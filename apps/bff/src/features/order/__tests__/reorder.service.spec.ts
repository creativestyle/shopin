import { ConflictException, NotFoundException } from '@nestjs/common'
import { LineItemNotSoldError } from '@core/contracts/cart/cart'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { VariantSaleStatus } from '@core/contracts/product/variant-sale-status'
import { ReorderService } from '../reorder.service'

const CART = { id: 'cart-1' } as CartResponse

const line = (name: string, variantId: string, quantity: number) => ({
  id: `line-${name}`,
  productId: `product-${name}`,
  variantId,
  sku: `sku-${name}`,
  quantity,
  name,
})

const cartLine = (name: string, variantId: string, quantity: number) => ({
  productId: `product-${name}`,
  variantId,
  quantity,
})

function createService({
  lines = [line('Shirt', '2', 3)],
  statuses = lines.map((): VariantSaleStatus => ({ sold: true })),
  getOrder = jest.fn().mockResolvedValue({ lineItems: lines }),
  addLineItems = jest.fn().mockResolvedValue(CART),
  addToCart = jest.fn().mockResolvedValue(CART),
}: {
  lines?: ReturnType<typeof line>[]
  statuses?: VariantSaleStatus[]
  getOrder?: jest.Mock
  addLineItems?: jest.Mock
  addToCart?: jest.Mock
} = {}) {
  const getSaleStatus = jest.fn().mockResolvedValue(statuses)
  const getOrCreateCart = jest.fn().mockResolvedValue(CART)
  const service = new ReorderService(
    { getServices: () => ({ productService: { getSaleStatus } }) } as never,
    { getOrder } as never,
    { addLineItems, addToCart, getOrCreateCart } as never
  )
  return {
    service,
    getOrder,
    getSaleStatus,
    addLineItems,
    addToCart,
    getOrCreateCart,
  }
}

describe('ReorderService.reorder', () => {
  it("asks the sale status of the order's variants and adds the sold lines in one cart update", async () => {
    const lines = [line('Shirt', '2', 3), line('Socks', '1', 1)]
    const { service, getOrder, getSaleStatus, addLineItems, addToCart } =
      createService({ lines })

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart: CART,
      leftOut: [],
      addedCount: 2,
    })
    expect(getOrder).toHaveBeenCalledWith('order-1')
    expect(getSaleStatus).toHaveBeenCalledWith([
      { productId: 'product-Shirt', variantId: '2', sku: 'sku-Shirt' },
      { productId: 'product-Socks', variantId: '1', sku: 'sku-Socks' },
    ])
    expect(addLineItems.mock.calls).toEqual([
      [[cartLine('Shirt', '2', 3), cartLine('Socks', '1', 1)]],
    ])
    expect(addToCart).not.toHaveBeenCalled()
  })

  it('names the lines left out and adds the others', async () => {
    const { service, addLineItems } = createService({
      lines: [
        line('Gone', '1', 1),
        line('Sold out', '2', 1),
        line('Shirt', '3', 2),
      ],
      statuses: [
        { sold: false },
        { sold: true, availableQuantity: 0 },
        { sold: true },
      ],
    })

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart: CART,
      leftOut: [
        { name: 'Gone', reason: 'not-sold' },
        { name: 'Sold out', reason: 'out-of-stock' },
      ],
      addedCount: 1,
    })
    expect(addLineItems).toHaveBeenCalledWith([cartLine('Shirt', '3', 2)])
  })

  it('caps a line at the quantity one cart line takes', async () => {
    const { service, addLineItems } = createService({
      lines: [line('Shirt', '1', 150)],
    })

    await service.reorder('order-1')

    expect(addLineItems).toHaveBeenCalledWith([cartLine('Shirt', '1', 99)])
  })

  it('adds the lines one by one after the platform refused the update, leaving out the refused ones', async () => {
    const after = { id: 'cart-1', version: 3 } as CartResponse
    const addToCart = jest
      .fn()
      .mockResolvedValueOnce(CART)
      .mockRejectedValueOnce(new LineItemNotSoldError())
      .mockResolvedValueOnce(after)
    const { service, addLineItems } = createService({
      lines: [
        line('Shirt', '1', 1),
        line('Gone', '2', 1),
        line('Socks', '3', 2),
      ],
      addLineItems: jest.fn().mockRejectedValue(new LineItemNotSoldError()),
      addToCart,
    })

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart: after,
      leftOut: [{ name: 'Gone', reason: 'not-sold' }],
      addedCount: 2,
    })
    expect(addLineItems).toHaveBeenCalledTimes(1)
    expect(addToCart.mock.calls).toEqual([
      [cartLine('Shirt', '1', 1)],
      [cartLine('Gone', '2', 1)],
      [cartLine('Socks', '3', 2)],
    ])
  })

  it('names the left-out lines in the order of the order, whether left out by plan or by the platform', async () => {
    const { service } = createService({
      lines: [
        line('Refused', '1', 1),
        line('Sold out', '2', 1),
        line('Shirt', '3', 1),
      ],
      statuses: [
        { sold: true },
        { sold: true, availableQuantity: 0 },
        { sold: true },
      ],
      addLineItems: jest.fn().mockRejectedValue(new LineItemNotSoldError()),
      addToCart: jest
        .fn()
        .mockRejectedValueOnce(new LineItemNotSoldError())
        .mockResolvedValueOnce(CART),
    })

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart: CART,
      leftOut: [
        { name: 'Refused', reason: 'not-sold' },
        { name: 'Sold out', reason: 'out-of-stock' },
      ],
      addedCount: 1,
    })
  })

  it('answers the active cart when the platform refuses every line one by one', async () => {
    const { service, getOrCreateCart } = createService({
      addLineItems: jest.fn().mockRejectedValue(new LineItemNotSoldError()),
      addToCart: jest.fn().mockRejectedValue(new LineItemNotSoldError()),
    })

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart: CART,
      leftOut: [{ name: 'Shirt', reason: 'not-sold' }],
      addedCount: 0,
    })
    expect(getOrCreateCart).toHaveBeenCalled()
  })

  it('fails with nothing added when the update fails otherwise, so a retry adds each line once', async () => {
    const conflict = new ConflictException()
    const { service, addToCart } = createService({
      addLineItems: jest.fn().mockRejectedValue(conflict),
    })

    await expect(service.reorder('order-1')).rejects.toBe(conflict)
    expect(addToCart).not.toHaveBeenCalled()
  })

  it('fails on any other error of a line added alone', async () => {
    const failure = new Error('down')
    const { service } = createService({
      addLineItems: jest.fn().mockRejectedValue(new LineItemNotSoldError()),
      addToCart: jest.fn().mockRejectedValue(failure),
    })

    await expect(service.reorder('order-1')).rejects.toBe(failure)
  })

  it('answers the active cart when no line can be added', async () => {
    const { service, getOrCreateCart, addLineItems } = createService({
      lines: [line('Gone', '1', 1)],
      statuses: [{ sold: false }],
    })

    await expect(service.reorder('order-1')).resolves.toEqual({
      cart: CART,
      leftOut: [{ name: 'Gone', reason: 'not-sold' }],
      addedCount: 0,
    })
    expect(addLineItems).not.toHaveBeenCalled()
    expect(getOrCreateCart).toHaveBeenCalled()
  })

  it("adds nothing for an order that is not the caller's", async () => {
    const { service, getSaleStatus, addLineItems } = createService({
      getOrder: jest.fn().mockRejectedValue(new NotFoundException()),
    })

    await expect(service.reorder('order-1')).rejects.toBeInstanceOf(
      NotFoundException
    )
    expect(getSaleStatus).not.toHaveBeenCalled()
    expect(addLineItems).not.toHaveBeenCalled()
  })
})
