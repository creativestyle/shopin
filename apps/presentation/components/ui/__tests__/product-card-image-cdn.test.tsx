import { render, screen } from '@testing-library/react'
import type * as ProductCardModule from '../product-card'

jest.mock('@/features/wishlist/product-card-wishlist-button', () => ({
  ProductCardWishlistButton: () => null,
}))

// An integration's image host, also on the CDN's list: the integration's loader wins
jest.mock('@/lib/images.generated', () => ({
  imageSources: [
    {
      hosts: ['shop-images.example'],
      loader: ({ src, width }: { src: string; width: number }) =>
        `${src}?w=${width}`,
    },
  ],
}))

// image-loader reads the image CDN once, when the card first loads it
process.env.NEXT_PUBLIC_IMAGE_CDN_URL =
  'https://img.example/cdn-cgi/image/width={width}/{url}'
process.env.NEXT_PUBLIC_IMAGE_CDN_HOSTS =
  'storage.googleapis.com,shop-images.example'
const { ProductCard } = require('../product-card') as typeof ProductCardModule

describe('ProductCard with an image CDN', () => {
  it('shows a product image on an allowed host through the CDN at the widths the page needs', () => {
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
    expect(img).toHaveAttribute(
      'src',
      `https://img.example/cdn-cgi/image/width=3840/${src}`
    )
    expect(img.getAttribute('srcset')).toContain(
      `https://img.example/cdn-cgi/image/width=640/${src} 640w`
    )
  })

  it('shows a product image on a host outside the allowed hosts as given, unoptimised', () => {
    const src = 'https://other.example/catalog/shirt.jpg'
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
    expect(img).not.toHaveAttribute('srcset')
  })

  it("shows a product image on a host an integration declares through the integration's loader, not the CDN", () => {
    const src = 'https://shop-images.example/catalog/shirt.jpg'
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
    expect(img).toHaveAttribute('src', `${src}?w=3840`)
    expect(img.getAttribute('srcset')).toContain(`${src}?w=640 640w`)
  })
})
