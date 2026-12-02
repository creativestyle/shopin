import type { Category } from '@core/integration-kit'
import { WishlistKeyService } from '../wishlist-key.service'
import { getWishlistKey } from '../wishlist.utils'
import {
  resolveIntegrations,
  selectionFor,
  type InstalledIntegration,
} from '../../../shop/shop'

const installed = (id: string, category: Category): InstalledIntegration => ({
  id,
  integration: {
    descriptor: { category, name: id, description: id, env: [], options: {} },
    module: class {},
    port: `${id}-${category}`,
  },
})

// A demo with commercetools as the default commerce and mock as a visitor's other choice
const DEMO = resolveIntegrations(
  { demo: true, commerce: ['commercetools', 'mock'] },
  [installed('commercetools', 'commerce'), installed('mock', 'commerce')]
)

describe('wishlist keys across commerce integrations', () => {
  it("keeps main's keys for the config's default commerce", () => {
    const { cookieSuffix } = selectionFor(DEMO, undefined)
    expect(getWishlistKey(true, cookieSuffix)).toBe('wishlist-guest')
    expect(getWishlistKey(false, cookieSuffix)).toBe('wishlist-logged')
  })

  it('gives another commerce its own keys (mock: as on main), so a switch keeps both wishlists', () => {
    const mock = new WishlistKeyService(
      selectionFor(DEMO, 'mock_none_none_none_none')
    )
    const commercetools = new WishlistKeyService(selectionFor(DEMO, undefined))

    expect(mock.getGuestWishlistKey()).toBe('wishlist-guest-mock')
    expect(mock.getLoggedInWishlistKey()).toBe('wishlist-logged-mock')
    expect(commercetools.getGuestWishlistKey()).not.toBe(
      mock.getGuestWishlistKey()
    )
  })
})
