import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cartKeys } from '../../cart-keys'
import { PromoCodeError } from '../../promo-code-error'
import { RateLimitError } from '@/lib/bff/utils/rate-limit-error'
import { SignedOutError } from '@/lib/bff/utils/signed-out'
import { usePromoCode } from '../use-promo-code'

const applyDiscountCode = jest.fn()
const removeDiscountCode = jest.fn()
jest.mock('../use-cart-service', () => ({
  useCartService: () => ({
    cartService: { applyDiscountCode, removeDiscountCode },
  }),
}))

const addToast = jest.fn()
jest.mock('@/components/ui/toast', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))

function renderWithCart(queryClient = new QueryClient()) {
  const hook = renderHook(() => usePromoCode(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
  return { ...hook, queryClient }
}

beforeEach(() => jest.clearAllMocks())

describe('usePromoCode applyCode', () => {
  it('puts the discounted cart into the cart query and reports success', async () => {
    const cart = {
      id: 'cart-1',
      version: 7,
      discountCodes: [{ code: 'SAVE10' }],
    }
    applyDiscountCode.mockResolvedValue(cart)
    const { result, queryClient } = renderWithCart()

    const outcome = await act(() =>
      result.current.applyCode({ code: 'SAVE10' })
    )

    expect(outcome).toMatchObject({ success: true })
    expect(applyDiscountCode).toHaveBeenCalledWith({ code: 'SAVE10' })
    expect(queryClient.getQueryData(cartKeys.all)).toEqual(cart)
    expect(result.current.feedback).toStrictEqual({
      type: 'success',
      message: 'cart.promoCode.success',
      cart: queryClient.getQueryData(cartKeys.all),
    })
  })

  it('ties the success message to the cached cart object, which useCart hands out', async () => {
    const before = { id: 'cart-1', discountCodes: [] }
    const after = { id: 'cart-1', discountCodes: [{ code: 'SAVE10' }] }
    const queryClient = new QueryClient()
    queryClient.setQueryData(cartKeys.all, before)
    applyDiscountCode.mockResolvedValue(after)
    const { result } = renderWithCart(queryClient)

    await act(() => result.current.applyCode({ code: 'SAVE10' }))

    const feedback = result.current.feedback
    expect(feedback?.type === 'success' && feedback.cart).toBe(
      queryClient.getQueryData(cartKeys.all)
    )
  })

  it.each([
    'invalid',
    'inactive',
    'outOfPeriod',
    'notApplicable',
    'usedUp',
    'notCombinable',
    'alreadyApplied',
  ] as const)(
    'shows the %s message for a code rejected with that reason',
    async (reason) => {
      applyDiscountCode.mockRejectedValue(new PromoCodeError(reason))
      const { result } = renderWithCart()

      await act(() => result.current.applyCode({ code: 'X' }))

      expect(result.current.feedback).toEqual({
        type: 'error',
        message: `cart.promoCode.errors.${reason}`,
      })
    }
  )

  it.each([
    ['a rejection without a reason', new PromoCodeError(null)],
    ['an unknown error', new Error('network down')],
  ])('shows the generic message for %s', async (_, error) => {
    applyDiscountCode.mockRejectedValue(error)
    const { result } = renderWithCart()

    await act(() => result.current.applyCode({ code: 'X' }))

    expect(result.current.feedback).toEqual({
      type: 'error',
      message: 'cart.promoCode.errors.generic',
    })
  })

  it.each([
    ['an apply', 'applyCode'],
    ['a remove', 'removeCode'],
  ] as const)(
    'shows no inline error for %s the BFF answers signed out: the signed-out notice says so',
    async (_, method) => {
      applyDiscountCode.mockRejectedValue(new SignedOutError())
      removeDiscountCode.mockRejectedValue(new SignedOutError())
      const { result } = renderWithCart()

      await act(() =>
        method === 'applyCode'
          ? result.current.applyCode({ code: 'X' })
          : result.current.removeCode({ discountCodeId: 'dc-1' })
      )

      expect(result.current.feedback).toBeNull()
    }
  )

  it('shows the too-many-requests message when rate limited', async () => {
    applyDiscountCode.mockRejectedValue(new RateLimitError())
    const { result } = renderWithCart()

    await act(() => result.current.applyCode({ code: 'X' }))

    expect(result.current.feedback).toEqual({
      type: 'error',
      message: 'cart.promoCode.errors.tooManyRequests',
    })
  })

  it('reports errors inline only, without a toast, and keeps the cart query', async () => {
    applyDiscountCode.mockRejectedValue(new PromoCodeError('outOfPeriod'))
    const queryClient = new QueryClient()
    const before = { id: 'cart-1' }
    queryClient.setQueryData(cartKeys.all, before)
    const { result } = renderWithCart(queryClient)

    const outcome = await act(() => result.current.applyCode({ code: 'OLD' }))

    expect(outcome).toMatchObject({ success: false })
    expect(addToast).not.toHaveBeenCalled()
    expect(queryClient.getQueryData(cartKeys.all)).toBe(before)
  })
})

describe('usePromoCode removeCode', () => {
  it('puts the cart without the code into the cart query and reports it', async () => {
    const cart = { id: 'cart-1', version: 8 }
    removeDiscountCode.mockResolvedValue(cart)
    const { result, queryClient } = renderWithCart()

    await act(() => result.current.removeCode({ discountCodeId: 'dc-1' }))

    expect(removeDiscountCode).toHaveBeenCalledWith({ discountCodeId: 'dc-1' })
    expect(queryClient.getQueryData(cartKeys.all)).toEqual(cart)
    expect(result.current.feedback).toStrictEqual({
      type: 'success',
      message: 'cart.promoCode.removed',
      cart: queryClient.getQueryData(cartKeys.all),
    })
  })

  it('shows the generic message inline when removal fails', async () => {
    removeDiscountCode.mockRejectedValue(new Error('down'))
    const { result } = renderWithCart()

    await act(() => result.current.removeCode({ discountCodeId: 'dc-1' }))

    expect(result.current.feedback).toEqual({
      type: 'error',
      message: 'cart.promoCode.errors.generic',
    })
    expect(addToast).not.toHaveBeenCalled()
  })
})

it('clears the feedback on request', async () => {
  applyDiscountCode.mockRejectedValue(new PromoCodeError('invalid'))
  const { result } = renderWithCart()
  await act(() => result.current.applyCode({ code: 'X' }))

  act(() => result.current.clearFeedback())

  expect(result.current.feedback).toBeNull()
})
