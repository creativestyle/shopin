/**
 * `PUT /bff/cart/fields` on a commerce platform without `setCartFields`: 501 naming the provider, before anything
 * is read or written (the scenario test/category-split/shop-write.spec.ts covers a platform that has it).
 */
import { CartService } from './cart.service'
import { runInRequest } from '../../common/request-store/request-store'

/** As the BFF calls it: while serving a request (its providers are read per request). */
const serving = <T>(fn: () => T): T => runInRequest({}, fn)

const service = (commerce: object, cartId?: string) =>
  new CartService(
    {} as never,
    { commerce } as never,
    {
      getGuestCartId: async () => cartId,
      getLoggedInCartId: async () => cartId,
    } as never,
    { getAuthStatus: async () => false } as never,
    {} as never
  )

describe('cart fields', () => {
  it('answers 501 naming the provider when the commerce port has no setCartFields', async () => {
    await expect(
      serving(() => service({}, 'c1').setFields({ giftMessage: 'Hi' }))
    ).rejects.toMatchObject({
      status: 501,
      message: expect.stringMatching(/"shop" does not store them/),
    })
  })
})
