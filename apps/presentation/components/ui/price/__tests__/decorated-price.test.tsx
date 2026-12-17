import { render, screen } from '@testing-library/react'
import { DecoratedPrice } from '../decorated-price'

describe('DecoratedPrice', () => {
  it('formats price correctly', () => {
    render(
      <DecoratedPrice
        price={1250}
        currency='EUR'
        locale='de'
      />
    )

    expect(screen.getByText(/12,50 €/)).toBeInTheDocument()
  })

  it('applies custom className', () => {
    render(
      <DecoratedPrice
        price={1250}
        currency='EUR'
        className='custom-class'
        locale='de'
      />
    )

    const element = screen.getByText(/12,50 €/)
    expect(element.parentElement).toHaveClass('custom-class')
  })

  it('marks a discount as the deleted earlier price and the inserted reduced price', () => {
    render(
      <DecoratedPrice
        price={1250}
        originalPrice={2000}
        currency='EUR'
        locale='de'
      />
    )

    expect(screen.getByRole('deletion')).toHaveTextContent(/20,00 €/)
    expect(screen.getByRole('insertion')).toHaveTextContent(/12,50 €/)
  })

  it('names the original and the reduced price for screen readers', () => {
    render(
      <DecoratedPrice
        price={1250}
        originalPrice={2000}
        currency='EUR'
        locale='de'
      />
    )

    expect(screen.getByRole('deletion')).toHaveTextContent(
      /^common\.originalPrice 20,00\s€$/
    )
    expect(screen.getByRole('insertion')).toHaveTextContent(
      /^common\.reducedPrice 12,50\s€$/
    )
  })

  it('adds no price labels without a discount', () => {
    render(
      <DecoratedPrice
        price={1250}
        currency='EUR'
        locale='de'
      />
    )

    expect(screen.queryByText(/common\./)).not.toBeInTheDocument()
  })

  it('marks no price as deleted or inserted without a discount', () => {
    render(
      <DecoratedPrice
        price={1250}
        currency='EUR'
        locale='de'
      />
    )

    expect(screen.queryByRole('deletion')).not.toBeInTheDocument()
    expect(screen.queryByRole('insertion')).not.toBeInTheDocument()
  })

  it.each([
    ['without a discount', undefined],
    ['with a discount', 2000],
  ])(
    'gives the price shown its amount in minor units %s',
    (_, originalPrice) => {
      render(
        <DecoratedPrice
          price={1250}
          originalPrice={originalPrice}
          currency='EUR'
          locale='de'
        />
      )

      expect(screen.getByText(/12,50 €/)).toHaveAttribute('value', '1250')
    }
  )

  it('renders the original price, the price and the VAT note in that order', () => {
    const { container } = render(
      <DecoratedPrice
        price={1250}
        originalPrice={2000}
        taxNote='inkl. MwSt.'
        currency='EUR'
        locale='de'
      />
    )

    const originalPrice = screen.getByText(/20,00 €/)
    const price = screen.getByText(/12,50 €/)
    const taxNote = screen.getByText('inkl. MwSt.')

    expect(originalPrice.compareDocumentPosition(price)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(price.compareDocumentPosition(taxNote)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    // A flex `order-*` class would override the DOM order checked above.
    const orderClasses = Array.from(container.querySelectorAll('*')).flatMap(
      (element) =>
        Array.from(element.classList).filter((name) =>
          /^(?:[a-z0-9-]+:)*-?order-/.test(name)
        )
    )
    expect(orderClasses).toEqual([])
  })
})
