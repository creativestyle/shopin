import { ConflictException, NotFoundException } from '@nestjs/common'
import {
  CartFieldsError,
  CartVersionConflictError,
  DiscountCodeError,
} from '@core/contracts/cart/cart'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CartService } from '../cart.service'
import { FrontendSafeException } from '../../../common/errors/frontend-safe.exception'

const CART = { id: 'cart-1', version: 7 } as CartResponse

function createService({
  cart = CART,
  getCart = jest.fn().mockResolvedValue(cart),
  addDiscountCode = jest.fn().mockResolvedValue(CART),
}: {
  cart?: CartResponse
  getCart?: jest.Mock
  addDiscountCode?: jest.Mock
} = {}) {
  const dataSourceFactory = {
    getServices: () => ({ cartService: { getCart, addDiscountCode } }),
  }
  const service = new CartService(
    dataSourceFactory as never,
    {} as never,
    {} as never,
    {} as never
  )
  jest.spyOn(service, 'getOrCreateCartId').mockResolvedValue('cart-1')
  return { service, addDiscountCode }
}

async function catchError(promise: Promise<unknown>): Promise<unknown> {
  return promise.catch((error: unknown) => error)
}

describe('CartService.applyDiscountCode', () => {
  it('applies the code to the current cart', async () => {
    const { service, addDiscountCode } = createService()

    await expect(service.applyDiscountCode({ code: 'SAVE10' })).resolves.toBe(
      CART
    )
    expect(addDiscountCode).toHaveBeenCalledWith('cart-1', 'SAVE10', {
      replaceDiscountCodeIds: [],
      expectedVersion: 7,
    })
  })

  it('rejects with alreadyApplied when a working code is on the cart', async () => {
    const { service, addDiscountCode } = createService({
      cart: {
        ...CART,
        discountCodes: [{ id: 'dc-1', code: 'SAVE5', applied: true }],
      },
    })

    const error = await catchError(service.applyDiscountCode({ code: 'X' }))

    expect(error).toBeInstanceOf(FrontendSafeException)
    expect((error as FrontendSafeException).reason).toBe('alreadyApplied')
    expect(addDiscountCode).not.toHaveBeenCalled()
  })

  it('replaces a code that no longer applies instead of keeping it next to the new one', async () => {
    const { service, addDiscountCode } = createService({
      cart: {
        ...CART,
        discountCodes: [{ id: 'dc-1', code: 'SAVE5', applied: false }],
      },
    })

    await service.applyDiscountCode({ code: 'SAVE10' })

    expect(addDiscountCode).toHaveBeenCalledWith('cart-1', 'SAVE10', {
      replaceDiscountCodeIds: ['dc-1'],
      expectedVersion: 7,
    })
  })

  it('re-checks once when a parallel update changed the cart, and rejects if a code landed', async () => {
    const getCart = jest
      .fn()
      .mockResolvedValueOnce(CART)
      .mockResolvedValueOnce({
        ...CART,
        version: 8,
        discountCodes: [{ id: 'dc-2', code: 'OTHER', applied: true }],
      })
    const { service, addDiscountCode } = createService({
      getCart,
      addDiscountCode: jest
        .fn()
        .mockRejectedValue(new CartVersionConflictError()),
    })

    const error = await catchError(service.applyDiscountCode({ code: 'X' }))

    expect((error as FrontendSafeException).reason).toBe('alreadyApplied')
    expect(getCart).toHaveBeenCalledTimes(2)
    expect(addDiscountCode).toHaveBeenCalledTimes(1)
  })

  it('applies the code on the re-check when the parallel update was unrelated', async () => {
    const updated = { ...CART, version: 9 }
    const getCart = jest
      .fn()
      .mockResolvedValueOnce(CART)
      .mockResolvedValueOnce({ ...CART, version: 8 })
    const addDiscountCode = jest
      .fn()
      .mockRejectedValueOnce(new CartVersionConflictError())
      .mockResolvedValueOnce(updated)
    const { service } = createService({ getCart, addDiscountCode })

    await expect(service.applyDiscountCode({ code: 'SAVE10' })).resolves.toBe(
      updated
    )
    expect(addDiscountCode).toHaveBeenLastCalledWith('cart-1', 'SAVE10', {
      replaceDiscountCodeIds: [],
      expectedVersion: 8,
    })
  })

  it('gives up with a 409 when the cart changes again during the re-check', async () => {
    const { service, addDiscountCode } = createService({
      addDiscountCode: jest
        .fn()
        .mockRejectedValue(new CartVersionConflictError()),
    })

    const error = await catchError(service.applyDiscountCode({ code: 'X' }))

    expect(error).toBeInstanceOf(ConflictException)
    expect(addDiscountCode).toHaveBeenCalledTimes(2)
  })

  it('translates DiscountCodeError into a frontend-safe reason', async () => {
    const { service } = createService({
      addDiscountCode: jest
        .fn()
        .mockRejectedValue(new DiscountCodeError('outOfPeriod')),
    })

    const error = await catchError(service.applyDiscountCode({ code: 'OLD' }))

    expect(error).toBeInstanceOf(FrontendSafeException)
    expect((error as FrontendSafeException).reason).toBe('outOfPeriod')
  })

  it('rethrows other integration errors unchanged', async () => {
    const failure = new Error('acme unavailable')
    const { service } = createService({
      addDiscountCode: jest.fn().mockRejectedValue(failure),
    })

    await expect(service.applyDiscountCode({ code: 'SAVE10' })).rejects.toBe(
      failure
    )
  })
})

describe('CartService passes cart edits to the integration', () => {
  function createPassThroughService() {
    const cartService = {
      addToCart: jest.fn().mockResolvedValue(CART),
      updateCartItem: jest.fn().mockResolvedValue(CART),
      removeCartItem: jest.fn().mockResolvedValue(CART),
      removeDiscountCode: jest.fn().mockResolvedValue(CART),
    }
    const service = new CartService(
      { getServices: () => ({ cartService }) } as never,
      {} as never,
      {} as never,
      {} as never
    )
    jest.spyOn(service, 'getOrCreateCartId').mockResolvedValue('cart-1')
    return { service, cartService }
  }

  it('adds a line to the current cart at the version the caller read', async () => {
    const { service, cartService } = createPassThroughService()

    await expect(
      service.addToCart({
        productId: 'p-1',
        variantId: '2',
        quantity: 1,
        version: 7,
      })
    ).resolves.toBe(CART)
    expect(cartService.addToCart).toHaveBeenCalledWith(
      'cart-1',
      'p-1',
      '2',
      1,
      {
        expectedVersion: 7,
      }
    )
  })

  it('updates a line on the current cart at the version the caller read', async () => {
    const { service, cartService } = createPassThroughService()

    await expect(
      service.updateCartItem({ lineItemId: 'li-1', quantity: 3, version: 7 })
    ).resolves.toBe(CART)
    expect(cartService.updateCartItem).toHaveBeenCalledWith(
      'cart-1',
      'li-1',
      3,
      {
        expectedVersion: 7,
      }
    )
  })

  it('removes the line when its quantity is set to 0', async () => {
    const { service, cartService } = createPassThroughService()

    await expect(
      service.updateCartItem({ lineItemId: 'li-1', quantity: 0, version: 7 })
    ).resolves.toBe(CART)
    expect(cartService.removeCartItem).toHaveBeenCalledWith('cart-1', 'li-1', {
      expectedVersion: 7,
    })
    expect(cartService.updateCartItem).not.toHaveBeenCalled()
  })

  it('removes a line from the current cart at the version the caller read', async () => {
    const { service, cartService } = createPassThroughService()

    await expect(
      service.removeCartItem({ lineItemId: 'li-1', version: 7 })
    ).resolves.toBe(CART)
    expect(cartService.removeCartItem).toHaveBeenCalledWith('cart-1', 'li-1', {
      expectedVersion: 7,
    })
  })

  it('answers 409 for a cart changed since the version read, and keeps that cart', async () => {
    const { service, cartService } = createPassThroughService()
    cartService.updateCartItem.mockRejectedValue(new CartVersionConflictError())
    const createCart = jest.spyOn(service, 'createCart')

    await expect(
      service.updateCartItem({ lineItemId: 'li-1', quantity: 3, version: 6 })
    ).rejects.toBeInstanceOf(ConflictException)
    expect(createCart).not.toHaveBeenCalled()
  })

  it('removes a discount code from the current cart by its id', async () => {
    const { service, cartService } = createPassThroughService()

    await expect(
      service.removeDiscountCode({ discountCodeId: 'dc-1' })
    ).resolves.toBe(CART)
    expect(cartService.removeDiscountCode).toHaveBeenCalledWith(
      'cart-1',
      'dc-1'
    )
  })
})

const STALE_ID = 'stale-cart'
const FRESH_ID = 'fresh-cart'

describe('CartService stale cart recovery', () => {
  let dataSourceCartService: {
    getCart: jest.Mock
    createCart: jest.Mock
    addToCart: jest.Mock
    addLineItems: jest.Mock
    updateCartItem: jest.Mock
    removeCartItem: jest.Mock
    getActiveCart: jest.Mock
    getShippingMethods: jest.Mock
    setCartFields: jest.Mock
    removeDiscountCode: jest.Mock
    writableCartFields: string[]
  }
  let cartIdService: {
    getGuestCartId: jest.Mock
    getLoggedInCartId: jest.Mock
    setGuestCartId: jest.Mock
    setLoggedInCartId: jest.Mock
    deleteGuestCartId: jest.Mock
    deleteLoggedInCartId: jest.Mock
  }
  let tokenProvider: { getAuthStatus: jest.Mock }
  let service: CartService

  beforeEach(() => {
    dataSourceCartService = {
      getCart: jest.fn(),
      createCart: jest.fn().mockResolvedValue({ id: FRESH_ID }),
      addToCart: jest.fn(),
      addLineItems: jest.fn(),
      updateCartItem: jest.fn(),
      removeCartItem: jest.fn(),
      getActiveCart: jest.fn().mockResolvedValue(null),
      getShippingMethods: jest.fn(),
      setCartFields: jest.fn(),
      removeDiscountCode: jest.fn(),
      writableCartFields: ['giftMessage'],
    }
    cartIdService = {
      getGuestCartId: jest.fn().mockResolvedValue(STALE_ID),
      getLoggedInCartId: jest.fn().mockResolvedValue(STALE_ID),
      setGuestCartId: jest.fn(),
      setLoggedInCartId: jest.fn(),
      deleteGuestCartId: jest.fn(),
      deleteLoggedInCartId: jest.fn(),
    }
    const dataSourceFactory = {
      getServices: () => ({ cartService: dataSourceCartService }),
      // the commerce platform's own sign-in: guest sessions come from the auth integration
      isPlatformSignIn: () => true,
    }
    tokenProvider = { getAuthStatus: jest.fn().mockResolvedValue(false) }
    const tokenStorageService = { hasAccessToken: () => true }

    service = new CartService(
      dataSourceFactory as never,
      cartIdService as never,
      tokenProvider as never,
      tokenStorageService as never
    )
  })

  describe('getCart', () => {
    it('returns the cart for a known id', async () => {
      const cart = { id: STALE_ID }
      dataSourceCartService.getCart.mockResolvedValue(cart)

      await expect(service.getCart()).resolves.toBe(cart)
      expect(cartIdService.deleteGuestCartId).not.toHaveBeenCalled()
    })

    it('clears the guest cookie and returns null when the stored cart no longer exists', async () => {
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.getCart()).resolves.toBeNull()
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(cartIdService.deleteLoggedInCartId).not.toHaveBeenCalled()
    })

    it('clears the logged-in cookie for a signed-in shopper', async () => {
      tokenProvider.getAuthStatus.mockResolvedValue(true)
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.getCart()).resolves.toBeNull()
      expect(cartIdService.deleteLoggedInCartId).toHaveBeenCalledTimes(1)
      expect(cartIdService.deleteGuestCartId).not.toHaveBeenCalled()
    })

    it('rethrows other errors without clearing the cookie', async () => {
      const error = new Error('boom')
      dataSourceCartService.getCart.mockRejectedValue(error)

      await expect(service.getCart()).rejects.toBe(error)
      expect(cartIdService.deleteGuestCartId).not.toHaveBeenCalled()
    })
  })

  describe('getOrCreateCart', () => {
    it('creates and stores a new cart when the stored one no longer exists', async () => {
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.getOrCreateCart()).resolves.toEqual({
        id: FRESH_ID,
      })
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(dataSourceCartService.createCart).toHaveBeenCalledTimes(1)
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
    })
  })

  describe('addToCart', () => {
    const request = { productId: 'p1', variantId: '1', quantity: 1 }

    it('answers 409 when the retry on the new cart meets a version the caller read on the old one', async () => {
      dataSourceCartService.addToCart
        .mockRejectedValueOnce(new NotFoundException('Cart not found'))
        .mockRejectedValueOnce(new CartVersionConflictError())
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(
        service.addToCart({ ...request, version: 5 })
      ).rejects.toBeInstanceOf(ConflictException)
    })

    it('clears a stale id, creates a new cart and retries once', async () => {
      const updated = { id: FRESH_ID, itemCount: 1 }
      dataSourceCartService.addToCart
        .mockRejectedValueOnce(new NotFoundException('Cart not found'))
        .mockResolvedValueOnce(updated)
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.addToCart(request)).resolves.toBe(updated)
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
      expect(dataSourceCartService.addToCart).toHaveBeenNthCalledWith(
        1,
        STALE_ID,
        'p1',
        '1',
        1,
        { expectedVersion: undefined }
      )
      expect(dataSourceCartService.addToCart).toHaveBeenNthCalledWith(
        2,
        FRESH_ID,
        'p1',
        '1',
        1,
        { expectedVersion: undefined }
      )
    })

    it('keeps the cart and rethrows when a nested resource is missing', async () => {
      const nested = new NotFoundException('Line item not found')
      dataSourceCartService.addToCart.mockRejectedValue(nested)
      dataSourceCartService.getCart.mockResolvedValue({ id: STALE_ID })

      await expect(service.addToCart(request)).rejects.toBe(nested)
      expect(cartIdService.deleteGuestCartId).not.toHaveBeenCalled()
      expect(dataSourceCartService.createCart).not.toHaveBeenCalled()
      expect(dataSourceCartService.addToCart).toHaveBeenCalledTimes(1)
    })
  })

  describe('addLineItems', () => {
    const items = [
      { productId: 'p1', variantId: '1', quantity: 2 },
      { productId: 'p2', quantity: 1 },
    ]

    it('clears a stale id, creates a new cart and adds every line to it', async () => {
      const updated = { id: FRESH_ID, itemCount: 3 }
      dataSourceCartService.addLineItems
        .mockRejectedValueOnce(new NotFoundException('Cart not found'))
        .mockResolvedValueOnce(updated)
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.addLineItems(items)).resolves.toBe(updated)
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
      expect(dataSourceCartService.addLineItems.mock.calls).toEqual([
        [STALE_ID, items],
        [FRESH_ID, items],
      ])
    })
  })

  describe('line-item mutations', () => {
    beforeEach(() => {
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )
    })

    it('updateCartItem returns a new empty cart instead of retrying on a stale id', async () => {
      dataSourceCartService.updateCartItem.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(
        service.updateCartItem({ lineItemId: 'li-1', quantity: 2 })
      ).resolves.toEqual({ id: FRESH_ID })
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
      expect(dataSourceCartService.updateCartItem).toHaveBeenCalledTimes(1)
    })

    it('removeCartItem returns a new empty cart instead of retrying on a stale id', async () => {
      dataSourceCartService.removeCartItem.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(
        service.removeCartItem({ lineItemId: 'li-1' })
      ).resolves.toEqual({ id: FRESH_ID })
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(dataSourceCartService.removeCartItem).toHaveBeenCalledTimes(1)
    })
  })

  describe('discount codes', () => {
    beforeEach(() => {
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )
    })

    it('applyDiscountCode returns a new empty cart instead of retrying on a stale id', async () => {
      await expect(
        service.applyDiscountCode({ code: 'SAVE10' })
      ).resolves.toEqual({ id: FRESH_ID })
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
      expect(dataSourceCartService.getCart).not.toHaveBeenCalledWith(FRESH_ID)
    })

    it('removeDiscountCode returns a new empty cart instead of retrying on a stale id', async () => {
      dataSourceCartService.removeDiscountCode.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(
        service.removeDiscountCode({ discountCodeId: 'dc-1' })
      ).resolves.toEqual({ id: FRESH_ID })
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
      expect(dataSourceCartService.removeDiscountCode).toHaveBeenCalledTimes(1)
    })
  })

  describe('setCartFields', () => {
    it('clears a stale id, creates a new cart and saves the fields on it', async () => {
      const fields = { giftMessage: 'Hello' }
      dataSourceCartService.setCartFields
        .mockRejectedValueOnce(new NotFoundException('Cart not found'))
        .mockResolvedValueOnce({ id: FRESH_ID, fields })
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.setCartFields({ fields })).resolves.toEqual({
        id: FRESH_ID,
        fields,
      })
      expect(cartIdService.setGuestCartId).toHaveBeenCalledWith(FRESH_ID)
      expect(dataSourceCartService.setCartFields).toHaveBeenNthCalledWith(
        2,
        FRESH_ID,
        fields
      )
    })

    it('passes any other error from the integration through unchanged', async () => {
      const failure = new Error('platform down')
      dataSourceCartService.setCartFields.mockRejectedValue(failure)

      await expect(
        service.setCartFields({ fields: { giftMessage: 'Hello' } })
      ).rejects.toBe(failure)
    })

    it.each(['otherType', 'invalidValue'] as const)(
      'answers a %s refusal from the integration as a frontend-safe 400',
      async (reason) => {
        dataSourceCartService.setCartFields.mockRejectedValue(
          new CartFieldsError(reason)
        )

        const error = await service
          .setCartFields({ fields: { giftMessage: 'Hello' } })
          .catch((e: unknown) => e)

        expect(error).toBeInstanceOf(FrontendSafeException)
        expect(error).toHaveProperty('reason', reason)
      }
    )
  })

  describe('getShippingMethods', () => {
    it('clears a stale id and returns no shipping methods', async () => {
      dataSourceCartService.getShippingMethods.mockRejectedValue(
        new NotFoundException('Cart not found')
      )
      dataSourceCartService.getCart.mockRejectedValue(
        new NotFoundException('Cart not found')
      )

      await expect(service.getShippingMethods()).resolves.toEqual({
        shippingMethods: [],
      })
      expect(cartIdService.deleteGuestCartId).toHaveBeenCalledTimes(1)
    })
  })
})

describe('CartService and the cart version last answered', () => {
  const updates = [
    ['removeCartItem', { lineItemId: 'li-1' }, 'li-1'],
    ['setBillingAddress', CART, CART],
    ['removeDiscountCode', { discountCodeId: 'dc-1' }, 'dc-1'],
  ] as const
  function createRemembering(known?: number, signedIn = false) {
    const port: Record<string, jest.Mock> = {}
    const others = ['getCart', 'addDiscountCode', 'getActiveCart']
    for (const name of [...others, ...updates.map(([update]) => update)]) {
      port[name] = jest.fn().mockResolvedValue({ ...CART, version: 8 })
    }
    port.getShippingMethods = jest.fn()
    const cartVersion = { known: jest.fn(() => known), remember: jest.fn() }
    const service = new CartService(
      { getServices: () => ({ cartService: port }) } as never,
      {
        getGuestCartId: async () => 'cart-1',
        getLoggedInCartId: async () => undefined,
        setLoggedInCartId: jest.fn(),
      } as never,
      { getAuthStatus: async () => signedIn } as never,
      {} as never,
      cartVersion as never
    )
    return { service, port, cartVersion }
  }

  it.each(updates)(
    '%s goes at the known version, and its answer is remembered',
    async (name, request, argument) => {
      const { service, port, cartVersion } = createRemembering(7)

      await service[name](request as never)

      expect(port[name]).toHaveBeenCalledWith('cart-1', argument, {
        knownVersion: 7,
      })
      expect(cartVersion.known).toHaveBeenCalledWith('cart-1')
      expect(cartVersion.remember).toHaveBeenCalledWith({ ...CART, version: 8 })
    }
  )

  it.each([
    ['a read', (s: CartService) => s.getCart()],
    ['a code', (s: CartService) => s.applyDiscountCode({ code: 'X' })],
    ['the active cart at sign-in', (s: CartService) => s.setupCartAfterLogin()],
    ['a cart found', (s: CartService) => s.getShippingMethods(), true],
  ])('remembers the version of %s', async (_name, answer, signedIn = false) => {
    const { service, cartVersion } = createRemembering(undefined, signedIn)

    await answer(service)

    expect(cartVersion.remember).toHaveBeenCalledTimes(1)
  })
})
