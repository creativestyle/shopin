import { getWishlistKey } from '../../../common/session/keys'

describe('wishlist keys across commerce providers', () => {
  it('gives each commerce provider its own keys, so a switch keeps both wishlists', () => {
    expect(getWishlistKey(true, 'mock')).toBe('wishlist-guest.mock')
    expect(getWishlistKey(false, 'mock')).toBe('wishlist-logged.mock')
    expect(getWishlistKey(true, 'platform-b')).not.toBe(
      getWishlistKey(true, 'mock')
    )
  })
})
