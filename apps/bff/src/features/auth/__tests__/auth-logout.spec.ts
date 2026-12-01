jest.mock('../../../data-source/providers', () => ({
  keyOf: (id: string) => id,
  isOwnSignIn: () => false,
  currentProviders: () => ({
    providers: { commerce: 'mock', auth: 'mock-idp' },
    unavailable: {},
  }),
}))

import { AuthService } from '../auth.service'
import { CartIdService } from '../../cart-id/cart-id.service'
import { WishlistIdService } from '../../wishlist-id/wishlist-id.service'
import { SessionService } from '../../../common/session/session.service'

/** One request's cookies: what the browser sent and what the response cleared. */
function cookieJar(names: string[]) {
  const jar = new Set(names)
  return {
    jar,
    getAllCookieNames: () => [...jar],
    clearCookie: (name: string) => void jar.delete(name),
  }
}

describe('AuthService.logout', () => {
  it('ends the session of every commerce provider: session, vault, carts and wishlists', async () => {
    const cookies = cookieJar([
      'cart-guest.mock-USD',
      'cart-logged.platform-b-EUR',
      'wishlist-guest.platform-b',
      'wishlist-logged.mock',
      'csrf_token',
      'shopin-guest-order.mock',
    ])
    const session = new SessionService(
      cookies as never,
      {} as never,
      {} as never,
      {}
    )
    const signOut = jest.spyOn(session, 'signOut').mockImplementation(() => {})
    jest.spyOn(session, 'identity').mockResolvedValue(undefined)
    const vault = { clearAll: jest.fn() }
    const tokens = { getAuthStatus: jest.fn(async () => undefined) }
    const service = new AuthService(
      { commerce: {}, auth: { signOut: jest.fn() } } as never,
      tokens as never,
      new CartIdService(session),
      new WishlistIdService(session),
      session,
      vault as never
    )

    await service.logout()

    expect(signOut).toHaveBeenCalled()
    expect(vault.clearAll).toHaveBeenCalled()
    // ids of the other commerce provider go too, not only this request's ("mock")
    expect([...cookies.jar]).toEqual(['csrf_token', 'shopin-guest-order.mock'])
  })
})
