import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  AddToCartModalProvider,
  useAddToCartModal,
  type AddToCartModalNotice,
} from '../cart-add-to-cart-modal-provider'

// Stand-in for the cart-backed sheet: shows what the provider passes it, and can finish closing.
jest.mock('../components/add-to-cart-modal', () => ({
  AddToCartModal: ({
    open,
    notice,
    onClosed,
  }: {
    open: boolean
    notice?: AddToCartModalNotice | null
    onClosed?: () => void
  }) => (
    <>
      <p data-testid='sheet'>
        {open ? 'open' : 'closed'}: {notice?.message ?? 'default confirmation'}
      </p>
      <button onClick={onClosed}>finish closing</button>
    </>
  ),
}))

function Controls() {
  const { setOpen } = useAddToCartModal()
  return (
    <>
      <button onClick={() => setOpen(true, { message: 'Order added' })}>
        open with notice
      </button>
      <button onClick={() => setOpen(true)}>open</button>
      <button onClick={() => setOpen(false)}>close</button>
    </>
  )
}

function renderProvider() {
  render(
    <AddToCartModalProvider>
      <Controls />
    </AddToCartModalProvider>
  )
  return userEvent.setup()
}

describe('AddToCartModalProvider', () => {
  it('keeps the notice through the slide-out and drops it once the sheet has closed', async () => {
    const user = renderProvider()

    await user.click(screen.getByRole('button', { name: 'open with notice' }))
    expect(screen.getByTestId('sheet')).toHaveTextContent('open: Order added')

    await user.click(screen.getByRole('button', { name: 'close' }))
    expect(screen.getByTestId('sheet')).toHaveTextContent('closed: Order added')

    await user.click(screen.getByRole('button', { name: 'finish closing' }))
    expect(screen.getByTestId('sheet')).toHaveTextContent(
      'closed: default confirmation'
    )
  })

  it('shows the default confirmation when opened without a notice, even before an earlier notice was dropped', async () => {
    const user = renderProvider()

    await user.click(screen.getByRole('button', { name: 'open with notice' }))
    await user.click(screen.getByRole('button', { name: 'close' }))
    await user.click(screen.getByRole('button', { name: 'open' }))

    expect(screen.getByTestId('sheet')).toHaveTextContent(
      'open: default confirmation'
    )
  })
})
