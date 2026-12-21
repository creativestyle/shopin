import { render, screen } from '@testing-library/react'
import { PriceBox } from '../price-box'
import type { DetailedPriceResponse } from '@core/contracts/core/detailed-price'

// Define proper types for the mock components
interface MockDecoratedPriceProps {
  price: number
  variant?: 'regular' | 'discount' | 'disabled'
  size?: 'small' | 'medium' | 'large'
  className?: string
  originalPriceClassName?: string
  wrapperClassName?: string
}

interface MockFormattedPriceProps extends Omit<
  DetailedPriceResponse,
  'regularPriceInCents'
> {
  className?: string
}

// Mock the child components to focus on PriceBox logic
jest.mock('../decorated-price', () => ({
  DecoratedPrice: ({
    price,
    variant,
    size,
    className,
    originalPriceClassName,
    wrapperClassName,
  }: MockDecoratedPriceProps) => (
    <div
      data-testid='decorated-price'
      data-price={price}
      data-variant={variant}
      data-size={size}
      data-price-class={className}
      data-original-price-class={originalPriceClassName}
      data-wrapper-class={wrapperClassName}
    >
      DecoratedPrice
    </div>
  ),
}))

jest.mock('../formatted-price', () => ({
  FormattedPrice: (props: MockFormattedPriceProps) => (
    <div
      data-testid='formatted-price'
      data-props={JSON.stringify(props)}
    >
      FormattedPrice
    </div>
  ),
}))

describe('PriceBox', () => {
  const mockPrice: DetailedPriceResponse = {
    regularPriceInCents: 1000,
    currency: 'EUR',
    regularUnitPriceInCents: 500,
  }

  it('renders with regular variant when no discount', () => {
    render(
      <PriceBox
        price={mockPrice}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-variant', 'regular')
  })

  it('renders with discount variant when discounted price exists', () => {
    const discountedPrice: DetailedPriceResponse = {
      ...mockPrice,
      discountedPriceInCents: 800,
    }

    render(
      <PriceBox
        price={discountedPrice}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-variant', 'discount')
  })

  it('renders with disabled variant when disabled prop is true', () => {
    render(
      <PriceBox
        price={mockPrice}
        disabled={true}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-variant', 'disabled')
  })

  it('uses discounted price when available', () => {
    const discountedPrice: DetailedPriceResponse = {
      ...mockPrice,
      discountedPriceInCents: 800,
    }

    render(
      <PriceBox
        price={discountedPrice}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-price', '800')
  })

  it('shows a discount to 0 as a discount, not the regular price', () => {
    render(
      <PriceBox
        price={{ ...mockPrice, discountedPriceInCents: 0 }}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-price', '0')
    expect(decoratedPrice).toHaveAttribute('data-variant', 'discount')
  })

  it('shows a free product at 0 with the regular variant', () => {
    render(
      <PriceBox
        price={{ ...mockPrice, regularPriceInCents: 0 }}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-price', '0')
    expect(decoratedPrice).toHaveAttribute('data-variant', 'regular')
  })

  it('uses regular price when no discount', () => {
    render(
      <PriceBox
        price={mockPrice}
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-price', '1000')
  })

  it('renders header when provided', () => {
    render(
      <PriceBox
        price={mockPrice}
        header='Special Price'
        locale='de'
      />
    )

    expect(screen.getByText('Special Price')).toBeInTheDocument()
  })

  it('renders footer when provided', () => {
    render(
      <PriceBox
        price={mockPrice}
        footer='per unit'
        locale='de'
      />
    )

    expect(screen.getByText('per unit')).toBeInTheDocument()
  })

  it('renders FormattedPrice when regularUnitPrice exists', () => {
    render(
      <PriceBox
        price={mockPrice}
        locale='de'
      />
    )

    expect(screen.getByTestId('formatted-price')).toBeInTheDocument()
  })

  it('does not render FormattedPrice when regularUnitPrice is missing', () => {
    const priceWithoutUnit: DetailedPriceResponse = {
      regularPriceInCents: 1000,
      currency: 'EUR',
    }

    render(
      <PriceBox
        price={priceWithoutUnit}
        locale='de'
      />
    )

    expect(screen.queryByTestId('formatted-price')).not.toBeInTheDocument()
  })

  describe('omnibus price', () => {
    const omnibusPrice: DetailedPriceResponse = {
      regularPriceInCents: 1000,
      discountedPriceInCents: 800,
      omnibusPriceInCents: 900,
      currency: 'EUR',
    }

    it('renders below the price row by default', () => {
      render(
        <PriceBox
          price={omnibusPrice}
          omnibusPriceLabel='30-day best price:'
          locale='de'
        />
      )

      const decoratedPrice = screen.getByTestId('decorated-price')
      const omnibus = screen.getByTestId('formatted-price')
      expect(decoratedPrice.parentElement).not.toContainElement(omnibus)
      expect(decoratedPrice).not.toHaveAttribute('data-wrapper-class')
      expect(omnibus).toHaveAttribute(
        'data-props',
        expect.stringContaining('"value":900')
      )
    })

    it('stacks with the prices below lg and joins their row from lg when inline', () => {
      render(
        <PriceBox
          price={omnibusPrice}
          omnibusPriceLabel='30-day best price:'
          omnibusInline
          locale='de'
        />
      )

      const decoratedPrice = screen.getByTestId('decorated-price')
      const row = decoratedPrice.parentElement
      const omnibus = screen.getByTestId('formatted-price')
      expect(row).toContainElement(omnibus)
      expect(row).toHaveClass('flex-col', 'lg:flex-row', 'whitespace-normal')
      expect(decoratedPrice.dataset.wrapperClass?.split(' ')).toEqual(
        expect.arrayContaining(['flex-col', 'items-center', 'lg:flex-row'])
      )
      expect(row).not.toHaveClass('whitespace-nowrap')
      expect(omnibus).toHaveAttribute(
        'data-props',
        expect.stringContaining('"prefixClassName":"block lg:inline"')
      )
    })

    it('is not rendered without a discount, even inline', () => {
      render(
        <PriceBox
          price={{ ...omnibusPrice, discountedPriceInCents: undefined }}
          omnibusPriceLabel='30-day best price:'
          omnibusInline
          locale='de'
        />
      )

      expect(screen.queryByTestId('formatted-price')).not.toBeInTheDocument()
    })
  })

  it('passes the price and original price classes to the decorated price', () => {
    render(
      <PriceBox
        price={mockPrice}
        priceClassName='font-bold'
        originalPriceClassName='text-xs'
        locale='de'
      />
    )

    const decoratedPrice = screen.getByTestId('decorated-price')
    expect(decoratedPrice).toHaveAttribute('data-price-class', 'font-bold')
    expect(decoratedPrice).toHaveAttribute(
      'data-original-price-class',
      'text-xs'
    )
  })

  it('applies custom className', () => {
    render(
      <PriceBox
        price={mockPrice}
        className='custom-class'
        locale='de'
      />
    )

    const container = screen.getByTestId('decorated-price').parentElement
    expect(container).toHaveClass('custom-class')
  })
})
