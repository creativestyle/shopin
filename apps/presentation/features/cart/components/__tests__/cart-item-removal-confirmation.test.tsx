import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { LineItemResponse } from '@core/contracts/cart/cart'
import { CartItemRemovalConfirmation } from '../cart-item-removal-confirmation'

jest.mock('next-intl', () => ({
  useTranslations:
    (namespace?: string) => (key: string, values?: Record<string, string>) => {
      const fullKey = namespace ? `${namespace}.${key}` : key
      return values ? `${fullKey}:${Object.values(values).join(',')}` : fullKey
    },
}))

const item = {
  id: 'line-1',
  productId: 'product-1',
  name: 'Shirt',
  quantity: 1,
  price: { regularPriceInCents: 2000, currency: 'EUR' },
} as LineItemResponse

function renderConfirmation(isRemoving = false) {
  const onConfirm = jest.fn()
  const onCancel = jest.fn()
  render(
    <CartItemRemovalConfirmation
      item={item}
      onConfirm={onConfirm}
      onCancel={onCancel}
      isRemoving={isRemoving}
    />
  )
  return { onConfirm, onCancel }
}

describe('CartItemRemovalConfirmation', () => {
  it('asks in an alert dialog and focuses the confirm button', () => {
    renderConfirmation()

    expect(
      screen.getByRole('alertdialog', {
        name: 'cart.item.removeConfirmation.message:Shirt',
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'cart.item.removeConfirmation.confirm',
      })
    ).toHaveFocus()
  })

  it('confirms with the confirm button', async () => {
    const { onConfirm, onCancel } = renderConfirmation()

    await userEvent.click(
      screen.getByRole('button', {
        name: 'cart.item.removeConfirmation.confirm',
      })
    )

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('cancels with the cancel button', async () => {
    const { onConfirm, onCancel } = renderConfirmation()

    await userEvent.click(
      screen.getByRole('button', {
        name: 'cart.item.removeConfirmation.cancel',
      })
    )

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('cancels on Escape', async () => {
    const { onConfirm, onCancel } = renderConfirmation()

    await userEvent.keyboard('{Escape}')

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('disables both buttons and shows progress while removing', () => {
    renderConfirmation(true)

    const confirm = screen.getByRole('button', {
      name: 'cart.item.removeConfirmation.confirm',
    })
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveTextContent('cart.item.removeConfirmation.removing')
    expect(
      screen.getByRole('button', {
        name: 'cart.item.removeConfirmation.cancel',
      })
    ).toBeDisabled()
  })
})
