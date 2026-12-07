import React, { type ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
import type { TeaserResponse } from '@core/contracts/content/teaser'
import { TeaserBlock } from '../teaser-block'
import { TeaserProductCarouselBlock } from '../teaser-product-carousel-block'
import { CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT } from '../../lib/carousel-grid-config'
import { BRAND_CAROUSEL_PRELOAD_ITEM_COUNT } from '../../lib/brand-grid-config'

jest.mock('next-intl/server', () => ({
  getLocale: jest.fn(async () => 'en'),
  getTranslations: jest.fn(async () => (key: string) => key),
}))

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

const ITEM_COUNT =
  Math.max(
    CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT,
    BRAND_CAROUSEL_PRELOAD_ITEM_COUNT
  ) + 2

const image = (i: number) => ({
  url: `https://cdn.example/item-${i}.jpg`,
  alt: `Item ${i}`,
})
const items = Array.from({ length: ITEM_COUNT }, (_, i) => ({
  image: image(i),
}))

const teasers: [string, TeaserResponse, number][] = [
  [
    'product carousel',
    {
      type: 'productCarousel',
      products: Array.from({ length: ITEM_COUNT }, (_, i) => ({
        id: `${i}`,
        slug: `item-${i}`,
        name: `Item ${i}`,
        image: { src: image(i).url, alt: image(i).alt },
      })),
    },
    CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT,
  ],
  [
    'teaser carousel',
    { type: 'carousel', items },
    CONTENT_CAROUSEL_PRELOAD_ITEM_COUNT,
  ],
  ['brand teaser', { type: 'brand', items }, BRAND_CAROUSEL_PRELOAD_ITEM_COUNT],
  ['slider', { type: 'slider', items }, 1],
]

// The product carousel is an async server component, so it is resolved first
async function renderTeaserBlock(teaser: TeaserResponse, imageEager: boolean) {
  const element = TeaserBlock({ teaser, imageEager }) as ReactElement<
    Parameters<typeof TeaserProductCarouselBlock>[0]
  >
  render(
    element.type === TeaserProductCarouselBlock
      ? await TeaserProductCarouselBlock(element.props)
      : element
  )
}

describe('TeaserBlock', () => {
  it.each(teasers)(
    'loads the first visible %s images eagerly, without high priority, when imageEager is set',
    async (_, teaser, eagerCount) => {
      await renderTeaserBlock(teaser, true)

      const images = screen.getAllByRole('img')
      expect(images.length).toBeGreaterThan(eagerCount)
      images.forEach((img, i) => {
        expect(img).toHaveAttribute(
          'loading',
          i < eagerCount ? 'eager' : 'lazy'
        )
        expect(img).not.toHaveAttribute('fetchpriority')
      })
    }
  )

  it.each(teasers)(
    'lazy-loads every %s image without imageEager',
    async (_, teaser) => {
      await renderTeaserBlock(teaser, false)

      for (const img of screen.getAllByRole('img')) {
        expect(img).toHaveAttribute('loading', 'lazy')
      }
    }
  )
})
