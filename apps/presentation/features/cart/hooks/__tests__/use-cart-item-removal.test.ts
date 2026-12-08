import { act, renderHook } from '@testing-library/react'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { useCartItemRemoval } from '../use-cart-item-removal'

const mockHandleRemove = jest.fn()

jest.mock('../use-remove-cart-item', () => ({
  useRemoveCartItem: () => ({
    handleRemove: mockHandleRemove,
    isPending: false,
  }),
}))

const item = { id: 'line-1', productId: 'product-1' } as LineItemResponse

describe('useCartItemRemoval', () => {
  beforeEach(() => {
    mockHandleRemove.mockReset()
    mockHandleRemove.mockResolvedValue({ success: true, data: {} })
  })

  it('asks for confirmation before removing', () => {
    const { result } = renderHook(() => useCartItemRemoval({ item }))
    expect(result.current.showConfirmation).toBe(false)

    act(() => result.current.handleRemoveClick())

    expect(result.current.showConfirmation).toBe(true)
    expect(mockHandleRemove).not.toHaveBeenCalled()
  })

  it('removes the line by its id on confirm and closes the confirmation', async () => {
    const { result } = renderHook(() => useCartItemRemoval({ item }))
    act(() => result.current.handleRemoveClick())

    await act(() => result.current.handleConfirm())

    expect(mockHandleRemove).toHaveBeenCalledWith({ lineItemId: 'line-1' })
    expect(result.current.showConfirmation).toBe(false)
  })

  it('closes the confirmation on cancel without removing', () => {
    const { result } = renderHook(() => useCartItemRemoval({ item }))
    act(() => result.current.handleRemoveClick())

    act(() => result.current.handleCancel())

    expect(result.current.showConfirmation).toBe(false)
    expect(mockHandleRemove).not.toHaveBeenCalled()
  })
})
