import { NotFoundException, RequestMethod } from '@nestjs/common'
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants'
import { ZodError } from 'zod'
import { CsrfGuard } from '../../csrf/csrf.guard'
import { OrderController } from '../order.controller'

const price = (regularPriceInCents: number) => ({
  regularPriceInCents,
  currency: 'EUR',
  fractionDigits: 2,
})

const CART = {
  id: 'cart-1',
  lineItems: [
    {
      id: 'line-1',
      productId: 'product-1',
      variantId: '2',
      quantity: 3,
      price: price(1000),
      total: price(3000),
      name: 'Shirt',
    },
  ],
  subtotal: price(3000),
  grandTotal: price(3000),
  currency: 'EUR',
  itemCount: 3,
}

const REORDERED = {
  cart: CART,
  leftOut: [{ name: 'Socks', reason: 'out-of-stock' }],
  addedCount: 1,
}

function createController(reorder: jest.Mock) {
  return {
    controller: new OrderController({} as never, { reorder } as never),
    reorder,
  }
}

describe('OrderController.reorder', () => {
  it('reorders the order the path names and answers the contract shape', async () => {
    const { controller, reorder } = createController(
      jest.fn().mockResolvedValue({
        ...REORDERED,
        cart: { ...CART, platformOnly: 'x' },
        platformOnly: 'x',
      })
    )

    await expect(controller.reorder('order-1')).resolves.toEqual(REORDERED)
    expect(reorder).toHaveBeenCalledWith('order-1')
  })

  it('refuses an answer that does not match the contract', async () => {
    const { controller } = createController(
      jest.fn().mockResolvedValue({ cart: CART, leftOut: [] })
    )

    await expect(controller.reorder('order-1')).rejects.toBeInstanceOf(ZodError)
  })

  it("passes a missing or another shopper's order on as not found (404)", async () => {
    const notFound = new NotFoundException('Order not found: order-1')
    const { controller } = createController(
      jest.fn().mockRejectedValue(notFound)
    )

    const error = await controller.reorder('order-1').catch((e: unknown) => e)

    expect(error).toBe(notFound)
    expect((error as NotFoundException).getStatus()).toBe(404)
  })

  it('is POST :orderId/reorder, answering 201', () => {
    const handler = OrderController.prototype.reorder

    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST
    )
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(':orderId/reorder')
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(201)
  })

  it('is protected by the CSRF guard', () => {
    const handler = OrderController.prototype.reorder

    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(CsrfGuard)
  })
})

describe('OrderController.createReturn', () => {
  it('is POST :orderId/returns, answering 200', () => {
    const handler = OrderController.prototype.createReturn

    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST
    )
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(':orderId/returns')
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(200)
  })

  it('is protected by the CSRF guard', () => {
    const handler = OrderController.prototype.createReturn

    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(CsrfGuard)
  })
})
