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

// A demo with commercetools as the default commerce, mock and Algolia as a visitor's other choices
const DEMO = resolveIntegrations(
  {
    demo: true,
    commerce: ['commercetools', 'mock'],
    search: ['commercetools-search', 'algolia'],
  },
  [
    installed('commercetools', 'commerce'),
    installed('mock', 'commerce'),
    installed('commercetools-search', 'search'),
    installed('algolia', 'search'),
  ]
)
const VISITOR = {
  'commercetools': undefined,
  'commercetools-algolia': 'commercetools_algolia_none_none_none',
  'mock': 'mock_commercetools-search_none_none_none',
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
  it("keeps main's key for the config's default commerce", () => {
    expect(
      getCartKey('USD', true, selectionFor(DEMO, undefined).cookieSuffix)
    ).toBe('cart-guest-USD')
    expect(
      getCartKey(
        'USD',
        false,
        selectionFor(DEMO, VISITOR['commercetools-algolia']).cookieSuffix
      )
    ).toBe('cart-logged-USD')
  })

  it('gives another commerce its own key (mock: as on main)', () => {
    const { cookieSuffix } = selectionFor(DEMO, VISITOR.mock)
    expect(getCartKey('USD', true, cookieSuffix)).toBe('cart-guest-USD-mock')
    expect(getCartKey('EUR', false, cookieSuffix)).toBe('cart-logged-EUR-mock')
  })
})

describe('CartIdService across commerce integrations', () => {
  it('does not hand a commercetools cart id to mock after a switch', async () => {
    const cookies = createCookieJar()
    await createCartIdService(cookies, 'commercetools').setGuestCartId(
      'ct-cart-1'
    )

    const mock = createCartIdService(cookies, 'mock')
    expect(await mock.getGuestCartId()).toBeUndefined()

    await mock.setGuestCartId('mock-cart-1')
    expect(
      await createCartIdService(cookies, 'commercetools').getGuestCartId()
    ).toBe('ct-cart-1')
    expect(await mock.getGuestCartId()).toBe('mock-cart-1')
  })

  it('keeps the cart when only the search integration switches', async () => {
    const cookies = createCookieJar()
    await createCartIdService(cookies, 'commercetools').setGuestCartId(
      'ct-cart-1'
    )

    expect(
      await createCartIdService(
        cookies,
        'commercetools-algolia'
      ).getGuestCartId()
    ).toBe('ct-cart-1')
  })

  it.each([
    ['mock', 'cart-guest-USD'],
    ['commercetools', 'cart-logged-USD-mock'],
  ] as const)(
    'clears only the cart cookies of %s, keeping %s',
    async (dataSource, keptKey) => {
      const cookies = createCookieJar()
      await createCartIdService(cookies, 'commercetools').setGuestCartId(
        'ct-cart-1'
      )
      await createCartIdService(cookies, 'mock').setLoggedInCartId(
        'mock-cart-1'
      )

      await createCartIdService(cookies, dataSource).deleteAllCartIds()

      expect([...cookies.jar.keys()]).toEqual([keptKey])
    }
  )

  it('clears the cart cookies of every commerce on sign-out', async () => {
    const cookies = createCookieJar()
    await createCartIdService(cookies, 'commercetools').setGuestCartId(
      'ct-cart-1'
    )
    await createCartIdService(cookies, 'mock').setLoggedInCartId('mock-cart-1')

    await createCartIdService(cookies, 'mock').deleteCartIdsOfAllDataSources()

    expect(cookies.jar.size).toBe(0)
  })
})

describe('isCartKeyOfCommerce', () => {
  it('matches the whole suffix: an id ending like another does not claim its cart', () => {
    expect(isCartKeyOfCommerce('cart-guest-USD-other-mock', 'mock', [])).toBe(
      false
    )
    expect(
      isCartKeyOfCommerce('cart-guest-USD-other-mock', 'other-mock', [])
    ).toBe(true)
    // the default commerce: no suffix, and none of the others'
    expect(isCartKeyOfCommerce('cart-guest-USD', undefined, ['mock'])).toBe(
      true
    )
    expect(
      isCartKeyOfCommerce('cart-guest-USD-other-mock', undefined, ['mock'])
    ).toBe(true)
    expect(
      isCartKeyOfCommerce('cart-guest-USD-mock', undefined, ['mock'])
    ).toBe(false)
  })
})
