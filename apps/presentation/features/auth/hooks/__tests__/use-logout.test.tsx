import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { useLogout } from '../use-logout'

const mockLogout = jest.fn()

jest.mock('../use-auth-service', () => ({
  useAuthService: () => ({ authService: { logout: mockLogout } }),
}))
jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

function renderLogout(onSuccess = jest.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(() => useLogout({ onSuccess }), { wrapper }).result
}

describe('useLogout', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('says sign-out failed when the BFF fails', async () => {
    mockLogout.mockRejectedValue(new Error('500 Internal Server Error (BFF)'))
    const result = renderLogout()

    await act(() => result.current.handleLogout())

    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'account.myAccount.logoutError',
    })
  })

  it('says accounts are not available when the shop serves no sign-in', async () => {
    mockLogout.mockRejectedValue(
      new Error('404 Not Found (BFF POST /auth/logout)')
    )
    const onSuccess = jest.fn()
    const result = renderLogout(onSuccess)

    await act(() => result.current.handleLogout())

    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'account.myAccount.accountsUnavailable',
    })
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
