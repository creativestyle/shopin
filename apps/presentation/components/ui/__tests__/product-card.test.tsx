import React from 'react'
import { render, screen } from '@testing-library/react'
import { ProductCard } from '../product-card'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import { expectNoAxeViolations } from '@/test-utils/axe'

jest.mock('@/features/wishlist/hooks/use-wishlist-operations', () => ({
  useWishlistOperations: () => ({ toggleWishlist: jest.fn() }),
}))
jest.mock('@/features/wishlist/hooks/use-wishlist-product-ids', () => ({
  useWishlistProductIds: () => ({ productKeys: new Set() }),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a
      href={href}
      {...rest}
    >
      {children}
    </a>
  ),
}))

describe('ProductCard', () => {
  it('shows a product image on a host no integration declares as given, unoptimised', () => {
    const src = 'https://storage.googleapis.com/catalog/shirt.jpg'
    render(
      <ProductCard
        data={{
          slug: 'shirt',
          name: 'Shirt',
          image: { src, alt: 'Shirt' },
          id: '1',
        }}
        locale='de'
      />
    )
    const img = screen.getByRole('img', { name: 'Shirt' })
    expect(img).toHaveAttribute('src', src)
    // one size only: no srcset repeating the same URL at every width
    expect(img).not.toHaveAttribute('srcset')
  })

  it('lazy-loads the image by default', () => {
    render(
      <ProductCard
        data={{
          slug: 'shirt',
          name: 'Shirt',
          image: { src: '/a.jpg', alt: 'Shirt' },
          id: '1',
        }}
        locale='de'
      />
    )
    expect(screen.getByRole('img', { name: 'Shirt' })).toHaveAttribute(
      'loading',
      'lazy'
    )
  })

  it('loads the image eagerly without high priority when imageEager is set', () => {
    render(
      <ProductCard
        data={{
          slug: 'shirt',
          name: 'Shirt',
          image: { src: '/a.jpg', alt: 'Shirt' },
          id: '1',
        }}
        locale='de'
        imageEager
      />
    )
    const img = screen.getByRole('img', { name: 'Shirt' })
    expect(img).toHaveAttribute('loading', 'eager')
    expect(img).not.toHaveAttribute('fetchpriority')
  })

  it('preloads the image with high priority when imagePreload is set', () => {
    render(
      <ProductCard
        data={{
          slug: 'shirt',
          name: 'Shirt',
          image: { src: '/a.jpg', alt: 'Shirt' },
          id: '1',
        }}
        locale='de'
        imagePreload
      />
    )
    const img = screen.getByRole('img', { name: 'Shirt' })
    expect(img).not.toHaveAttribute('loading')
    expect(img).toHaveAttribute('fetchpriority', 'high')
  })

  it('renders link to product slug and basic data', () => {
    const price: BasicPriceResponse = {
      regularPriceInCents: 1000,
      currency: 'EUR',
      fractionDigits: 2,
    }
    const data: ProductCardResponse & { slug: string; name: string } = {
      slug: 'nice-product',
      name: 'Nice Product',
      price,
      image: { src: '/img.jpg', alt: 'alt' },
      id: '1',
    }

    render(
      <ProductCard
        data={data}
        locale='de'
      />
    )
    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('href', '/p/nice-product')
    expect(screen.getByText('Nice Product')).toBeInTheDocument()
  })
  it('shows the original, current and 30-day best price in one price row', () => {
    const { container } = render(
      <ProductCard
        data={{
          slug: 'nice-product',
          name: 'Nice Product',
          price: {
            regularPriceInCents: 10049,
            discountedPriceInCents: 7738,
            omnibusPriceInCents: 7500,
            currency: 'EUR',
            fractionDigits: 2,
          },
          image: { src: '/img.jpg', alt: 'alt' },
          id: '1',
        }}
        locale='de'
      />
    )

    const original = container.querySelector('del')
    const omnibus = screen
      .getByText('productCard.omnibusPrice')
      .closest('p') as HTMLElement
    const row = omnibus.parentElement
    expect(original).toHaveTextContent(/100,49/)
    expect(omnibus).toHaveTextContent(/75,00/)
    expect(row).toContainElement(original)
    expect(row).toHaveClass('flex-col', 'lg:flex-row')
    expect(original).toHaveClass('text-sm/[1.6]', 'font-normal')
    const current = container.querySelector('ins')?.parentElement
    expect(current).toHaveTextContent(/77,38/)
    expect(current).toHaveClass('text-base/[1.6]', 'font-bold')
  })

  it('shows no amount when the product has no price in the store currency', () => {
    const data: ProductCardResponse = {
      slug: 'nice-product',
      name: 'Nice Product',
      image: { src: '/img.jpg', alt: 'alt' },
      id: '1',
    }

    const { container } = render(
      <ProductCard
        data={data}
        locale='de'
      />
    )

    expect(screen.getByText('Nice Product')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/€|\d+,\d{2}/)
  })

  it('is an article named after its product', () => {
    render(
      <ProductCard
        data={{
          slug: 'shirt',
          name: 'Shirt',
          image: { src: '/a.jpg', alt: 'Shirt' },
          id: '1',
        }}
        locale='de'
      />
    )
    expect(screen.getByRole('article', { name: 'Shirt' })).toBeInTheDocument()
  })

  it('shows the amount when the product has a price', () => {
    const data: ProductCardResponse = {
      slug: 'nice-product',
      name: 'Nice Product',
      price: { regularPriceInCents: 1000, currency: 'EUR', fractionDigits: 2 },
      image: { src: '/img.jpg', alt: 'alt' },
      id: '1',
    }

    render(
      <ProductCard
        data={data}
        locale='de'
      />
    )

    expect(screen.getByText(/10,00\s€/)).toBeInTheDocument()
  })

  it('has no accessibility violations with a discounted price', async () => {
    const { container } = render(
      <ProductCard
        data={{
          slug: 'shirt',
          name: 'Shirt',
          price: {
            regularPriceInCents: 2000,
            discountedPriceInCents: 1500,
            currency: 'EUR',
            fractionDigits: 2,
          },
          image: { src: '/shirt.jpg', alt: 'Shirt' },
          id: '1',
        }}
        locale='de'
      />
    )

    await expectNoAxeViolations(container)
  })
})
