import { Logger, NotFoundException } from '@nestjs/common'
import { WishlistService } from './wishlist.service'

const STALE_ID = 'stale-wishlist'
const FRESH_ID = 'fresh-wishlist'

/** A platform failure whose text holds a shopper's name and phone. */
const PERSONAL_FAILURE = new Error('Jane Doe, +49 170 1234567: request failed')

function createWishlist(id: string) {
  return { id, version: 1, items: [], itemCount: 0 }
}

describe('WishlistService', () => {
  let dataSourceWishlistService: {
    getWishlist: jest.Mock
    getOrCreateWishlist: jest.Mock
    addToWishlist: jest.Mock
    removeFromWishlist: jest.Mock
  }
  let wishlistIdService: {
    getLoggedInWishlistId: jest.Mock
    getGuestWishlistId: jest.Mock
    setLoggedInWishlistId: jest.Mock
    setGuestWishlistId: jest.Mock
    deleteLoggedInWishlistId: jest.Mock
    deleteGuestWishlistId: jest.Mock
  }
  let tokenProvider: { getAuthStatus: jest.Mock }
  let service: WishlistService

  afterEach(() => jest.restoreAllMocks())

  beforeEach(() => {
    dataSourceWishlistService = {
      getWishlist: jest.fn(),
      getOrCreateWishlist: jest.fn(),
      addToWishlist: jest.fn(),
      removeFromWishlist: jest.fn(),
    }
    wishlistIdService = {
      getLoggedInWishlistId: jest.fn(),
      getGuestWishlistId: jest.fn().mockResolvedValue(STALE_ID),
      setLoggedInWishlistId: jest.fn(),
      setGuestWishlistId: jest.fn(),
      deleteLoggedInWishlistId: jest.fn(),
      deleteGuestWishlistId: jest.fn().mockImplementation(async () => {
        wishlistIdService.getGuestWishlistId.mockResolvedValue(undefined)
      }),
    }
    const dataSourceFactory = {
      getServices: () => ({ wishlistService: dataSourceWishlistService }),
      // the commerce platform's own sign-in: guest sessions come from the auth integration
      isPlatformSignIn: () => true,
    }
    tokenProvider = { getAuthStatus: jest.fn().mockResolvedValue(false) }
    const tokenStorageService = { hasAccessToken: () => true }

    service = new WishlistService(
      dataSourceFactory as never,
      wishlistIdService as never,
      tokenProvider as never,
      tokenStorageService as never
    )
  })

  it('keeps the wishlist ID and rethrows when a nested resource is missing', async () => {
    const itemNotFound = new NotFoundException('Wishlist item not found')
    dataSourceWishlistService.removeFromWishlist.mockRejectedValue(itemNotFound)
    dataSourceWishlistService.getWishlist.mockResolvedValue(
      createWishlist(STALE_ID)
    )

    await expect(
      service.removeFromWishlist({ lineItemId: 'gone' })
    ).rejects.toBe(itemNotFound)

    expect(dataSourceWishlistService.getWishlist).toHaveBeenCalledWith(STALE_ID)
    expect(wishlistIdService.deleteGuestWishlistId).not.toHaveBeenCalled()
    expect(dataSourceWishlistService.getOrCreateWishlist).not.toHaveBeenCalled()
    expect(dataSourceWishlistService.removeFromWishlist).toHaveBeenCalledTimes(
      1
    )
  })

  it('clears the stale ID and retries on a fresh wishlist when the wishlist is missing', async () => {
    const freshWishlist = createWishlist(FRESH_ID)
    dataSourceWishlistService.addToWishlist
      .mockRejectedValueOnce(new NotFoundException('Wishlist not found'))
      .mockResolvedValueOnce(freshWishlist)
    dataSourceWishlistService.getWishlist.mockRejectedValue(
      new NotFoundException('Wishlist not found')
    )
    dataSourceWishlistService.getOrCreateWishlist.mockResolvedValue(
      freshWishlist
    )

    const result = await service.addToWishlist({ productId: 'p1' })

    expect(result).toBe(freshWishlist)
    expect(wishlistIdService.deleteGuestWishlistId).toHaveBeenCalledTimes(1)
    expect(wishlistIdService.setGuestWishlistId).toHaveBeenCalledWith(FRESH_ID)
    expect(dataSourceWishlistService.addToWishlist).toHaveBeenNthCalledWith(
      1,
      STALE_ID,
      { productId: 'p1' }
    )
    expect(dataSourceWishlistService.addToWishlist).toHaveBeenNthCalledWith(
      2,
      FRESH_ID,
      { productId: 'p1' }
    )
  })

  it('clears the guest cookie a logged-in user fell back to when its wishlist is missing', async () => {
    tokenProvider.getAuthStatus.mockResolvedValue(true)
    wishlistIdService.getLoggedInWishlistId.mockResolvedValue(undefined)
    dataSourceWishlistService.getWishlist.mockRejectedValue(
      new NotFoundException('Wishlist not found')
    )

    await expect(service.getWishlist()).resolves.toBeNull()

    expect(wishlistIdService.deleteGuestWishlistId).toHaveBeenCalledTimes(1)
    expect(wishlistIdService.deleteLoggedInWishlistId).not.toHaveBeenCalled()
  })

  it('rethrows non-404 errors without checking the wishlist', async () => {
    const failure = new Error('boom')
    dataSourceWishlistService.addToWishlist.mockRejectedValue(failure)

    await expect(service.addToWishlist({ productId: 'p1' })).rejects.toBe(
      failure
    )

    expect(dataSourceWishlistService.getWishlist).not.toHaveBeenCalled()
    expect(wishlistIdService.deleteGuestWishlistId).not.toHaveBeenCalled()
  })

  it('logs a failed guest wishlist fetch with its error, keeping the error text out of the message', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    dataSourceWishlistService.getWishlist.mockRejectedValue(PERSONAL_FAILURE)

    await expect(service.getGuestWishlistItemsForMerge()).resolves.toEqual([])

    expect(warn).toHaveBeenCalledWith(
      { err: PERSONAL_FAILURE },
      'Failed to fetch guest wishlist items for merge'
    )
  })

  it('logs a guest item that failed to merge with its error, keeping the error text out of the message', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    dataSourceWishlistService.getOrCreateWishlist.mockResolvedValue(
      createWishlist(FRESH_ID)
    )
    dataSourceWishlistService.addToWishlist.mockRejectedValue(PERSONAL_FAILURE)

    await service.setupWishlistAfterLogin(undefined, [{ productId: 'p1' }])

    expect(warn).toHaveBeenCalledWith(
      { err: PERSONAL_FAILURE },
      'Failed to merge product p1 from guest wishlist'
    )
  })

  describe('merging the guest wishlist at sign-in', () => {
    const CUSTOMER_ID = 'customer-wishlist'
    const ITEMS = ['p1', 'p2', 'p3', 'p4', 'p5'].map((productId) => ({
      productId,
      variantId: '2',
    }))
    let addItemsToWishlist: jest.Mock
    let warn: jest.SpyInstance

    /** The customer's list at `version`, with these products on it */
    const listOf = (version: number, ...productIds: string[]) => ({
      ...createWishlist(CUSTOMER_ID),
      version,
      items: productIds.map((id) => ({ id: `item-${id}`, product: { id } })),
    })
    /** The products added one by one, in turn */
    const addedOneByOne = () =>
      dataSourceWishlistService.addToWishlist.mock.calls.map(
        ([, { productId }]) => productId
      )

    beforeEach(() => {
      warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
      tokenProvider.getAuthStatus.mockResolvedValue(true)
      wishlistIdService.getLoggedInWishlistId.mockResolvedValue(CUSTOMER_ID)
      dataSourceWishlistService.getOrCreateWishlist.mockResolvedValue(listOf(7))
      addItemsToWishlist = jest.fn().mockResolvedValue(listOf(8))
      Object.assign(dataSourceWishlistService, { addItemsToWishlist })
    })

    it('adds five items in one call, at the version of the list it read', async () => {
      await service.setupWishlistAfterLogin(undefined, ITEMS)

      expect(addItemsToWishlist.mock.calls).toEqual([
        [CUSTOMER_ID, ITEMS, { expectedVersion: 7 }],
      ])
      expect(dataSourceWishlistService.addToWishlist).not.toHaveBeenCalled()
      expect(dataSourceWishlistService.getWishlist).not.toHaveBeenCalled()
    })

    it('leaves out the products already on the list', async () => {
      dataSourceWishlistService.getOrCreateWishlist.mockResolvedValue(
        listOf(7, 'p1', 'p4')
      )

      await service.setupWishlistAfterLogin(undefined, ITEMS)

      expect(addItemsToWishlist).toHaveBeenCalledWith(
        CUSTOMER_ID,
        [ITEMS[1], ITEMS[2], ITEMS[4]],
        { expectedVersion: 7 }
      )
    })

    it('calls nothing when every product is on the list, or there is none', async () => {
      dataSourceWishlistService.getOrCreateWishlist.mockResolvedValue(
        listOf(7, 'p1')
      )

      await service.setupWishlistAfterLogin(undefined, [ITEMS[0]!])
      await service.setupWishlistAfterLogin(undefined, [])

      expect(addItemsToWishlist).not.toHaveBeenCalled()
      expect(dataSourceWishlistService.addToWishlist).not.toHaveBeenCalled()
    })

    it('adds the others one by one when the call is refused for one product, and logs that one', async () => {
      const refusal = new Error('product p3 is gone')
      addItemsToWishlist.mockRejectedValue(refusal)
      dataSourceWishlistService.getWishlist.mockResolvedValue(listOf(7))
      dataSourceWishlistService.addToWishlist.mockImplementation(
        async (_id: string, { productId }: { productId: string }) => {
          if (productId === 'p3') {
            throw refusal
          }
          return listOf(8)
        }
      )

      await service.setupWishlistAfterLogin(undefined, ITEMS)

      expect(addedOneByOne()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5'])
      expect(warn.mock.calls).toEqual([
        [{ err: refusal }, expect.stringContaining('one by one')],
        [{ err: refusal }, 'Failed to merge product p3 from guest wishlist'],
      ])
    })

    it('adds only what is still missing after a conflict with another sign-in', async () => {
      addItemsToWishlist.mockRejectedValue(new Error('conflict'))
      dataSourceWishlistService.getWishlist.mockResolvedValue(
        listOf(8, 'p1', 'p2', 'p3')
      )

      await service.setupWishlistAfterLogin(undefined, ITEMS)

      expect(dataSourceWishlistService.getWishlist).toHaveBeenCalledWith(
        CUSTOMER_ID
      )
      expect(addedOneByOne()).toEqual(['p4', 'p5'])
    })

    it('adds nothing twice when the call landed but its answer was lost', async () => {
      addItemsToWishlist.mockRejectedValue(new Error('timeout'))
      dataSourceWishlistService.getWishlist.mockResolvedValue(
        listOf(8, 'p1', 'p2', 'p3', 'p4', 'p5')
      )

      await service.setupWishlistAfterLogin(undefined, ITEMS)

      expect(dataSourceWishlistService.addToWishlist).not.toHaveBeenCalled()
    })

    it('adds nothing blindly when the list cannot be read again', async () => {
      const down = new Error('platform down')
      addItemsToWishlist.mockRejectedValue(new Error('timeout'))
      dataSourceWishlistService.getWishlist.mockRejectedValue(down)

      await expect(
        service.setupWishlistAfterLogin(undefined, ITEMS)
      ).rejects.toBe(down)

      expect(dataSourceWishlistService.addToWishlist).not.toHaveBeenCalled()
    })

    it('adds the items one by one with an integration that has no call for several', async () => {
      Object.assign(dataSourceWishlistService, {
        addItemsToWishlist: undefined,
      })

      await service.setupWishlistAfterLogin(undefined, ITEMS)

      expect(dataSourceWishlistService.addToWishlist.mock.calls).toEqual(
        ITEMS.map((item) => [CUSTOMER_ID, item])
      )
      expect(dataSourceWishlistService.getWishlist).not.toHaveBeenCalled()
      expect(warn).not.toHaveBeenCalled()
    })
  })
})
