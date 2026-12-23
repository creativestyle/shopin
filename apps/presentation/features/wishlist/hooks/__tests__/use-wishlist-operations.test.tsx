import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { SignedOutError } from '@/lib/bff/utils/signed-out'
import { wishlistKeys } from '../../wishlist-keys'
import { useWishlistOperations } from '../use-wishlist-operations'

const mockAddItem = jest.fn()
const mockRemoveItem = jest.fn()

jest.mock('../use-wishlist-service', () => ({
  useWishlistService: () => ({
    wishlistService: { addItem: mockAddItem, removeItem: mockRemoveItem },
  }),
}))

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

/** The operations, over a wishlist that holds product p-1 as line-1. */
function renderOperations() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  queryClient.setQueryData(wishlistKeys.productIds(), {
    items: [{ id: 'line-1', product: { id: 'p-1' } }],
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(() => useWishlistOperations(), { wrapper }).result
}

describe('useWishlistOperations', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it.each([
    ['an add', 'p-2', false],
    ['a remove', 'p-1', true],
  ] as const)(
    'shows no error for %s the BFF answers signed out: the signed-out notice says so',
    async (_, productId, inWishlist) => {
      mockAddItem.mockRejectedValue(new SignedOutError())
      mockRemoveItem.mockRejectedValue(new SignedOutError())
      const result = renderOperations()

      await act(() =>
        result.current
          .toggleWishlist(productId, inWishlist)
          .catch(() => undefined)
      )

      expect(
        mockAddItem.mock.calls.length + mockRemoveItem.mock.calls.length
      ).toBe(1)
      expect(addToast).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['an add', 'p-2', false, 'wishlist.addError'],
    ['a remove', 'p-1', true, 'wishlist.removeError'],
  ] as const)(
    'shows any other failure of %s as an error',
    async (_, productId, inWishlist, message) => {
      mockAddItem.mockRejectedValue(new Error('500 Internal Server Error'))
      mockRemoveItem.mockRejectedValue(new Error('500 Internal Server Error'))
      const result = renderOperations()

      await act(() =>
        result.current
          .toggleWishlist(productId, inWishlist)
          .catch(() => undefined)
      )

      expect(addToast).toHaveBeenCalledWith({
        type: 'error',
        children: message,
      })
    }
  )
})
