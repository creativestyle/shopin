import { renderHook } from '@testing-library/react'
import { addToast } from '@/components/ui/toast'
import { useMutationErrorHandler } from '../mutations'
import { SignedOutError } from '../signed-out'

jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

describe('useMutationErrorHandler', () => {
  beforeEach(() => jest.mocked(addToast).mockClear())

  it('shows no error for a sign-in the BFF ended: the signed-out notice says so', () => {
    const { result } = renderHook(() => useMutationErrorHandler())

    result.current(new SignedOutError(), 'Could not save')

    expect(addToast).not.toHaveBeenCalled()
  })

  it('shows any other failure as an error', () => {
    const { result } = renderHook(() => useMutationErrorHandler())

    result.current(new Error('500 Internal Server Error'), 'Could not save')

    expect(addToast).toHaveBeenCalledWith({
      type: 'error',
      children: 'Could not save',
    })
  })
})
