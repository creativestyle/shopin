import type { Category } from '@core/integration-kit'
import { CartIdService } from '../cart-id.service'
import { CartKeyService } from '../cart-key.service'
import { getCartKey, isCartKeyOfCommerce } from '../cart.utils'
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

// A demo with acme as the default commerce, mock and Finder as a visitor's other choices
const DEMO = resolveIntegrations(
  {
    demo: true,
    commerce: ['acme', 'mock'],
    search: ['acme-search', 'finder'],
  },
  [
    installed('acme', 'commerce'),
    installed('mock', 'commerce'),
    installed('acme-search', 'search'),
    installed('finder', 'search'),
  ]
)
const VISITOR = {
  'acme': undefined,
  'acme-finder': 'acme_finder_none_none_none',
  'mock': 'mock_acme-search_none_none_none',
} as const

function createCookieJar() {
  const jar = new Map<string, string>()
  return {
    jar,
    getCookie: (name: string) => jar.get(name),
    setCookie: (name: string, value: string) => {
      jar.set(name, value)
    },
    clearCookie: (name: string) => {
      jar.delete(name)
    },
    createCookieOptions: () => ({}),
    getAllCookieNames: () => Array.from(jar.keys()),
  }
}

function createCartIdService(
  cookies: ReturnType<typeof createCookieJar>,
  visitor: keyof typeof VISITOR
) {
  const languageProvider = { getCurrentLanguage: () => 'en-US' }
  const cartKeyService = new CartKeyService(
    languageProvider as never,
    selectionFor(DEMO, VISITOR[visitor])
  )
  return new CartIdService(cartKeyService, cookies as never)
}

describe('getCartKey', () => {
  it('names a cart by its store, also when two stores share a currency', () => {
    expect(getCartKey('de-DE', true)).not.toBe(getCartKey('de-AT', true))
  })

  it("keeps main's key for the config's default commerce", () => {
    expect(
      getCartKey('en-US', true, selectionFor(DEMO, undefined).cookieSuffix)
    ).toBe('cart-guest-en-US')
    expect(
      getCartKey(
        'en-US',
        false,
        selectionFor(DEMO, VISITOR['acme-finder']).cookieSuffix
      )
    ).toBe('cart-logged-en-US')
  })

  it('gives another commerce its own key (mock: as on main)', () => {
    const { cookieSuffix } = selectionFor(DEMO, VISITOR.mock)
    expect(getCartKey('en-US', true, cookieSuffix)).toBe(
      'cart-guest-en-US-mock'
    )
    expect(getCartKey('de-DE', false, cookieSuffix)).toBe(
      'cart-logged-de-DE-mock'
    )
  })
})

describe('CartIdService across commerce integrations', () => {
  it('does not hand an acme cart id to mock after a switch', async () => {
    const cookies = createCookieJar()
    await createCartIdService(cookies, 'acme').setGuestCartId('ct-cart-1')

    const mock = createCartIdService(cookies, 'mock')
    expect(await mock.getGuestCartId()).toBeUndefined()

    await mock.setGuestCartId('mock-cart-1')
    expect(await createCartIdService(cookies, 'acme').getGuestCartId()).toBe(
      'ct-cart-1'
    )
    expect(await mock.getGuestCartId()).toBe('mock-cart-1')
  })

  it('keeps the cart when only the search integration switches', async () => {
    const cookies = createCookieJar()
    await createCartIdService(cookies, 'acme').setGuestCartId('ct-cart-1')

    expect(
      await createCartIdService(cookies, 'acme-finder').getGuestCartId()
    ).toBe('ct-cart-1')
  })

  it.each([
    ['mock', 'cart-guest-en-US'],
    ['acme', 'cart-logged-en-US-mock'],
  ] as const)(
    'clears only the cart cookies of %s, keeping %s',
    async (dataSource, keptKey) => {
      const cookies = createCookieJar()
      await createCartIdService(cookies, 'acme').setGuestCartId('ct-cart-1')
      await createCartIdService(cookies, 'mock').setLoggedInCartId(
        'mock-cart-1'
      )

      await createCartIdService(cookies, dataSource).deleteAllCartIds()

      expect([...cookies.jar.keys()]).toEqual([keptKey])
    }
  )

  it('clears the cart cookies of every commerce on sign-out', async () => {
    const cookies = createCookieJar()
    await createCartIdService(cookies, 'acme').setGuestCartId('ct-cart-1')
    await createCartIdService(cookies, 'mock').setLoggedInCartId('mock-cart-1')

    await createCartIdService(cookies, 'mock').deleteCartIdsOfAllDataSources()

    expect(cookies.jar.size).toBe(0)
  })

  it.each(['deleteGuestCartId', 'deleteCartIdsOfAllDataSources'] as const)(
    '%s clears the cart version too',
    async (clear) => {
      const cookies = createCookieJar()
      cookies.setCookie('cart-version', '567890ab.7')
      await createCartIdService(cookies, 'acme')[clear]()
      expect(cookies.jar.size).toBe(0)
    }
  )
})

describe('isCartKeyOfCommerce', () => {
  it('matches the whole suffix: an id ending like another does not claim its cart', () => {
    expect(isCartKeyOfCommerce('cart-guest-en-US-other-mock', 'mock', [])).toBe(
      false
    )
    expect(
      isCartKeyOfCommerce('cart-guest-en-US-other-mock', 'other-mock', [])
    ).toBe(true)
    // the default commerce: no suffix, and none of the others'
    expect(isCartKeyOfCommerce('cart-guest-en-US', undefined, ['mock'])).toBe(
      true
    )
    expect(
      isCartKeyOfCommerce('cart-guest-en-US-other-mock', undefined, ['mock'])
    ).toBe(true)
    expect(
      isCartKeyOfCommerce('cart-guest-en-US-mock', undefined, ['mock'])
    ).toBe(false)
  })
})
