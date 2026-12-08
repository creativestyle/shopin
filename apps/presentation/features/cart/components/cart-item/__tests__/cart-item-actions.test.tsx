import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CartItemActions } from '../cart-item-actions'

jest.mock('next-intl', () => ({
  useTranslations:
    (namespace?: string) => (key: string, values?: Record<string, string>) => {
      const fullKey = namespace ? `${namespace}.${key}` : key
      return values ? `${fullKey}:${Object.values(values).join(',')}` : fullKey
    },
}))

jest.mock('@/features/wishlist/wishlist-toggle-button', () => ({
  WishlistToggleButton: () => null,
}))

describe('CartItemActions', () => {
  it.each([
    ['icon-only', 'cart.item.removeNamed:Shirt'],
    ['with-text', 'cart.item.removeAction'],
  ] as const)(
    'asks to remove the line from the %s remove button',
    async (variant, name) => {
      const onRemoveClick = jest.fn()
      render(
        <CartItemActions
          variant={variant}
          productId='product-1'
          itemName='Shirt'
          onRemoveClick={onRemoveClick}
        />
      )

      await userEvent.click(screen.getByRole('button', { name }))

      expect(onRemoveClick).toHaveBeenCalledTimes(1)
    }
  )

  it('disables the remove button while the line is being removed', () => {
    render(
      <CartItemActions
        variant='with-text'
        productId='product-1'
        itemName='Shirt'
        onRemoveClick={jest.fn()}
        isRemoving
      />
    )

    expect(
      screen.getByRole('button', { name: 'cart.item.removeAction' })
    ).toBeDisabled()
  })
})
