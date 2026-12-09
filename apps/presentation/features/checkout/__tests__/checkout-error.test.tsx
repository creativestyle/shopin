import { fireEvent, render, screen } from '@testing-library/react'
import { CheckoutError } from '../checkout-error'

jest.mock('@/lib/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

describe('CheckoutError', () => {
  it('shows the translated message, a retry and a way back to the cart', () => {
    const retry = jest.fn()
    render(<CheckoutError retry={retry} />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'checkout.title' })
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('checkout.loadError')
    fireEvent.click(screen.getByRole('button', { name: 'checkout.retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(
      screen.getByRole('link', { name: 'checkout.backToCart' })
    ).toHaveAttribute('href', '/cart')
  })
})
