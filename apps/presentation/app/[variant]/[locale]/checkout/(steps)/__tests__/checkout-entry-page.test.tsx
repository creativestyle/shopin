/**
 * @jest-environment node
 */
import Page from '../page'
import { redirect } from '@/lib/navigation'
import { ensureCheckoutEntry } from '@/features/checkout/checkout-server-guard'

jest.mock('@/lib/navigation', () => ({
  redirect: jest.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`)
  }),
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
jest.mock('@/features/checkout/checkout-server-guard', () => ({
  ensureCheckoutEntry: jest.fn(async () => null),
}))
let mockSignIn = true
jest.mock('@/features/store-config/get-store-config-server', () => ({
  getStoreConfig: async () => ({ signIn: mockSignIn }),
}))
jest.mock('@/features/cart/cart-hydration-boundary', () => ({
  CartHydrationBoundary: ({ children }: { children: unknown }) => children,
}))
jest.mock('../checkout-entry-client', () => ({
  CheckoutEntryClient: () => null,
}))

const params = Promise.resolve({ variant: '~shop', locale: 'en' })

describe('/checkout', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockSignIn = true
  })

  it('offers sign-in, guest checkout and a new account while the shop has sign-in', async () => {
    await expect(Page({ params })).resolves.toBeTruthy()

    expect(redirect).not.toHaveBeenCalled()
  })

  it('sends a guest straight to billing in a shop without sign-in', async () => {
    mockSignIn = false

    await expect(Page({ params })).rejects.toThrow(
      'NEXT_REDIRECT /checkout/billing'
    )
    expect(redirect).toHaveBeenCalledWith({
      href: '/checkout/billing',
      locale: 'en',
    })
  })

  it('still sends a cart past billing on to its next step in a shop without sign-in', async () => {
    mockSignIn = false
    jest.mocked(ensureCheckoutEntry).mockImplementationOnce(async () => {
      throw new Error('NEXT_REDIRECT /checkout/shipping')
    })

    await expect(Page({ params })).rejects.toThrow(
      'NEXT_REDIRECT /checkout/shipping'
    )
    expect(redirect).not.toHaveBeenCalled()
  })
})
