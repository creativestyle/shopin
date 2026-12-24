import { act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { customerKeys } from '@/features/customer/customer-keys'
import { notifySignedOut } from '@/lib/bff/utils/signed-out'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'
import { SIGNED_OUT_TOAST_ID, SignedOutNotice } from '../signed-out-notice'

jest.unmock('next-intl')
jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

/** The notice in `locale`, over a signed-in customer's cached data. */
function renderNotice(locale: TestLocale) {
  const queryClient = new QueryClient()
  queryClient.setQueryData(customerKeys.me(), { id: 'customer-1' })
  queryClient.setQueryData(cartKeys.all, { id: 'cart-1' })
  const view = renderInLocale(
    <QueryClientProvider client={queryClient}>
      <SignedOutNotice />
    </QueryClientProvider>,
    locale
  )
  return { queryClient, ...view }
}

describe('SignedOutNotice', () => {
  beforeEach(() => jest.mocked(addToast).mockClear())

  it.each([
    ['en', 'You have been signed out.'],
    ['de', 'Sie wurden abgemeldet.'],
  ] as const)(
    'says the shopper was signed out in %s, one toast however many requests answer it',
    (locale, message) => {
      renderNotice(locale)

      act(() => {
        notifySignedOut()
        notifySignedOut()
      })

      expect(jest.mocked(addToast).mock.calls).toEqual([
        [{ id: SIGNED_OUT_TOAST_ID, type: 'info', children: message }],
        [{ id: SIGNED_OUT_TOAST_ID, type: 'info', children: message }],
      ])
    }
  )

  it("forgets the signed-in customer's data, as sign-out does", () => {
    const { queryClient } = renderNotice('en')

    act(() => notifySignedOut())

    expect(queryClient.getQueryData(customerKeys.me())).toBeUndefined()
    expect(queryClient.getQueryData(cartKeys.all)).toBeUndefined()
  })

  it('stops listening once it unmounts', () => {
    const { unmount } = renderNotice('en')
    unmount()

    notifySignedOut()

    expect(addToast).not.toHaveBeenCalled()
  })
})
