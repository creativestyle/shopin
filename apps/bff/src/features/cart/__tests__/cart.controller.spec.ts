import { BadRequestException } from '@nestjs/common'
import { GUARDS_METADATA } from '@nestjs/common/constants'
import {
  InsufficientStockError,
  LineItemNotSoldError,
} from '@core/contracts/cart/cart'
import { FrontendSafeException } from '../../../common/errors/frontend-safe.exception'
import { CsrfGuard } from '../../csrf/csrf.guard'
import { CartController } from '../cart.controller'

const CART = {
  id: 'cart-1',
  lineItems: [],
  subtotal: { regularPriceInCents: 2000, currency: 'EUR', fractionDigits: 2 },
  discountAmount: {
    regularPriceInCents: 1000,
    currency: 'EUR',
    fractionDigits: 2,
  },
  grandTotal: { regularPriceInCents: 1000, currency: 'EUR', fractionDigits: 2 },
  currency: 'EUR',
  itemCount: 2,
  discountCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }],
}

function createController() {
  const cartService = {
    applyDiscountCode: jest
      .fn()
      .mockResolvedValue({ ...CART, platformOnly: 'x' }),
    removeDiscountCode: jest
      .fn()
      .mockResolvedValue({ ...CART, platformOnly: 'x' }),
  }
  return {
    controller: new CartController(cartService as never),
    cartService,
  }
}

describe('CartController discount codes', () => {
  it('applies the code and answers the cart in the contract shape', async () => {
    const { controller, cartService } = createController()

    const cart = await controller.applyDiscountCode({ code: 'SAVE10' })

    expect(cartService.applyDiscountCode).toHaveBeenCalledWith({
      code: 'SAVE10',
    })
    expect(cart).toEqual(CART)
  })

  it('removes the code by its id', async () => {
    const { controller, cartService } = createController()

    await expect(
      controller.removeDiscountCode({ discountCodeId: 'dc-1' })
    ).resolves.toEqual(CART)
    expect(cartService.removeDiscountCode).toHaveBeenCalledWith({
      discountCodeId: 'dc-1',
    })
  })

  it('protects apply by the CSRF guard and the secure rate limit', () => {
    const handler = CartController.prototype.applyDiscountCode

    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(CsrfGuard)
    expect(Reflect.getMetadata('THROTTLER:SKIPdefault', handler)).toBe(true)
    expect(Reflect.getMetadataKeys(handler)).toContain('THROTTLER:LIMITsecure')
  })

  it('protects remove by the CSRF guard', () => {
    const handler = CartController.prototype.removeDiscountCode

    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(CsrfGuard)
  })
})

describe('CartController.addToCart', () => {
  const request = { productId: 'p-1', variantId: '2', quantity: 1 }

  it('answers 400 for a product the shop no longer sells, keeping the refusal as its cause', async () => {
    const notSold = new LineItemNotSoldError()
    const controller = new CartController({
      addToCart: jest.fn().mockRejectedValue(notSold),
    } as never)

    const error = await controller.addToCart(request).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(BadRequestException)
    expect((error as BadRequestException).getStatus()).toBe(400)
    expect((error as BadRequestException).cause).toBe(notSold)
  })

  it('answers 400 insufficientStock with the stock for an add past it', async () => {
    const controller = new CartController({
      addToCart: jest.fn().mockRejectedValue(new InsufficientStockError(2)),
    } as never)

    const error = await controller.addToCart(request).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(FrontendSafeException)
    expect(error).toMatchObject({
      reason: 'insufficientStock',
      details: { availableQuantity: 2 },
    })
  })

  it('passes any other error on unchanged', async () => {
    const failure = new Error('down')
    const controller = new CartController({
      addToCart: jest.fn().mockRejectedValue(failure),
    } as never)

    await expect(controller.addToCart(request)).rejects.toBe(failure)
  })

  it('answers the cart in the contract shape', async () => {
    const addToCart = jest
      .fn()
      .mockResolvedValue({ ...CART, platformOnly: 'x' })
    const controller = new CartController({ addToCart } as never)

    await expect(controller.addToCart(request)).resolves.toEqual(CART)
    expect(addToCart).toHaveBeenCalledWith(request)
  })
})
