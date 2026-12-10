import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  AddToCartModalProvider,
  useAddToCartModal,
  type AddToCartModalNotice,
} from '../cart-add-to-cart-modal-provider'

// Stand-in for the cart-backed sheet: shows what the provider passes it.
jest.mock('../components/add-to-cart-modal', () => ({
  AddToCartModal: ({
    open,
    notice,
  }: {
    open: boolean
    notice?: AddToCartModalNotice | null
  }) => (open ? <p>{notice?.message ?? 'default confirmation'}</p> : null),
}))

function Controls() {
  const { setOpen, setNotice } = useAddToCartModal()
  return (
    <>
      <button
        onClick={() => {
          setNotice({ message: 'Order added' })
          setOpen(true)
        }}
      >
        open with notice
      </button>
      <button onClick={() => setOpen(true)}>open</button>
      <button onClick={() => setOpen(false)}>close</button>
    </>
  )
}

describe('AddToCartModalProvider', () => {
  it('shows a notice until the sheet closes, then the default confirmation again', async () => {
    const user = userEvent.setup()
    render(
      <AddToCartModalProvider>
        <Controls />
      </AddToCartModalProvider>
    )

    await user.click(screen.getByRole('button', { name: 'open with notice' }))
    expect(screen.getByText('Order added')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'close' }))
    await user.click(screen.getByRole('button', { name: 'open' }))
    expect(screen.getByText('default confirmation')).toBeInTheDocument()
  })
})
