import React from 'react'
import { render, screen } from '@testing-library/react'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import { ProductCarouselSlider } from '../product-carousel-slider'
import { CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT } from '../../lib/carousel-grid-config'

jest.mock('@/features/wishlist/product-card-wishlist-button', () => ({
  ProductCardWishlistButton: () => null,
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    href,
    children,
  }: {
    href: string
    children: React.ReactNode
  }) => <a href={href}>{children}</a>,
}))

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
})

const products: ProductCardResponse[] = Array.from(
  { length: CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT + 2 },
  (_, i) => ({
    id: `${i}`,
    slug: `product-${i}`,
    name: `Product ${i}`,
    image: { src: `/product-${i}.jpg`, alt: `Product ${i}` },
  })
)

const getImages = () => screen.getAllByRole('img')

describe('ProductCarouselSlider', () => {
  it('lazy-loads every image by default', () => {
    render(
      <ProductCarouselSlider
        products={products}
        locale='en'
      />
    )

    for (const img of getImages()) {
      expect(img).toHaveAttribute('loading', 'lazy')
    }
  })

  it('loads the first visible images eagerly, without high priority, when imageEager is set', () => {
    render(
      <ProductCarouselSlider
        products={products}
        locale='en'
        imageEager
      />
    )

    const images = getImages()
    images.forEach((img, i) => {
      expect(img).toHaveAttribute(
        'loading',
        i < CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT ? 'eager' : 'lazy'
      )
      expect(img).not.toHaveAttribute('fetchpriority')
    })
  })

  it('gives the first visible images high priority when imagePreload is set', () => {
    render(
      <ProductCarouselSlider
        products={products}
        locale='en'
        imagePreload
      />
    )

    const images = getImages()
    images.forEach((img, i) => {
      if (i < CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT) {
        expect(img).toHaveAttribute('fetchpriority', 'high')
      } else {
        expect(img).toHaveAttribute('loading', 'lazy')
      }
    })
  })
})
