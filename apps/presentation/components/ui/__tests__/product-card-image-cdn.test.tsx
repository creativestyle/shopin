import { fireEvent, render, screen } from '@testing-library/react'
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

describe('ProductCard when an image fails to load', () => {
  const shirt = 'https://storage.googleapis.com/catalog/shirt.jpg'
  const cdnUrl = (src: string) =>
    `https://img.example/cdn-cgi/image/width=3840/${src}`
  const card = (src: string) => (
    <ProductCard
      data={{ slug: 'shirt', name: 'Shirt', image: { src, alt: '' }, id: '1' }}
      locale='de'
    />
  )
  const image = () => screen.getByRole('img', { name: 'Shirt' })

  it('shows an image the CDN cannot fetch from its original URL, without a srcset', () => {
    render(card(shirt))
    expect(image()).toHaveAttribute('src', cdnUrl(shirt))
    fireEvent.error(image())
    expect(image()).toHaveAttribute('src', shirt)
    expect(image()).not.toHaveAttribute('srcset')
  })

  it('does not load the original URL again when that fails too', () => {
    render(card(shirt))
    fireEvent.error(image())
    expect(image()).toHaveAttribute('src', shirt)
    // Records a write of the same URL as well: it would start the request again
    const writes = new MutationObserver(() => {})
    writes.observe(image(), { attributeFilter: ['src', 'srcset'] })
    fireEvent.error(image())
    expect(writes.takeRecords()).toEqual([])
  })

  it('loads the next image through the CDN again after a fallback', () => {
    const { rerender } = render(card(shirt))
    fireEvent.error(image())
    const shoe = 'https://storage.googleapis.com/catalog/shoe.jpg'
    rerender(card(shoe))
    expect(image()).toHaveAttribute('src', cdnUrl(shoe))
    expect(image().getAttribute('srcset')).toContain(cdnUrl(shoe))
    fireEvent.error(image())
    expect(image()).toHaveAttribute('src', shoe)
  })

  // What a browser reports for an image that failed; jsdom loads none
  const stubBroken = (currentSrc: string) => {
    const proto = HTMLImageElement.prototype
    jest.spyOn(proto, 'complete', 'get').mockReturnValue(true)
    jest.spyOn(proto, 'naturalWidth', 'get').mockReturnValue(0)
    jest.spyOn(proto, 'currentSrc', 'get').mockReturnValue(currentSrc)
  }
  afterEach(() => jest.restoreAllMocks())

  it('shows an image that failed before hydration from its original URL', () => {
    stubBroken(cdnUrl(shirt))
    render(card(shirt))
    expect(image()).toHaveAttribute('src', shirt)
    expect(image()).not.toHaveAttribute('srcset')
  })

  it('loads a new image through the CDN while the element still reports the old, broken one', () => {
    const { rerender } = render(card(shirt))
    fireEvent.error(image())
    fireEvent.error(image())
    stubBroken(shirt)
    const shoe = 'https://storage.googleapis.com/catalog/shoe.jpg'
    rerender(card(shoe))
    expect(image()).toHaveAttribute('src', cdnUrl(shoe))
    expect(image().getAttribute('srcset')).toContain(cdnUrl(shoe))
  })

  it('does not request an image again on hydration', () => {
    const { container, unmount } = render(card(shirt))
    const html = container.innerHTML
    unmount()
    const page = document.body.appendChild(document.createElement('div'))
    page.innerHTML = html
    // With an `onError` prop, next/image writes `src` again here
    const write = jest.spyOn(HTMLImageElement.prototype, 'src', 'set')
    render(card(shirt), { container: page, hydrate: true })
    expect(image()).toHaveAttribute('src', cdnUrl(shirt))
    expect(write).not.toHaveBeenCalled()
  })

  it.each([
    ['a host outside the allowed hosts', 'https://other.example/a.jpg'],
    ["an integration's host", 'https://shop-images.example/a.jpg'],
  ])('leaves an image on %s as it is', (_host, src) => {
    render(card(src))
    const before = image().cloneNode() as HTMLElement
    fireEvent.error(image())
    expect(image().getAttribute('src')).toBe(before.getAttribute('src'))
    expect(image().getAttribute('srcset')).toBe(before.getAttribute('srcset'))
  })
})
