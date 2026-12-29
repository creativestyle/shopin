import type { ReactElement, ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { TeaserBrandBlock } from '../teaser-brand-block'
import { TeaserCarouselBlock } from '../teaser-carousel-block'
import { TeaserImageBlock } from '../teaser-image-block'
import { TeaserSliderBlock } from '../teaser-slider-block'

jest.mock('@/lib/navigation', () => ({
  Link: ({ children, ...props }: { children?: ReactNode }) => (
    <a {...props}>{children}</a>
  ),
}))

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })),
})

const item = {
  image: { url: 'https://cdn.example/tile.jpg', alt: 'Tile' },
  link: { url: '/tile', label: 'Tile' },
}

const teasers: [string, ReactElement][] = [
  [
    'image teaser',
    <TeaserImageBlock
      key='image'
      teaser={{ type: 'image', ...item }}
    />,
  ],
  [
    'carousel tile',
    <TeaserCarouselBlock
      key='carousel'
      teaser={{ type: 'carousel', items: [item] }}
    />,
  ],
  [
    'brand tile',
    <TeaserBrandBlock
      key='brand'
      teaser={{ type: 'brand', items: [item] }}
    />,
  ],
  [
    'slider slide without a headline',
    <TeaserSliderBlock
      key='slider'
      teaser={{ type: 'slider', items: [item] }}
    />,
  ],
]

describe('Linked teaser images', () => {
  it.each(teasers)(
    "draw the %s's focus ring inside the link, above the image its frame clips",
    (_, teaser) => {
      render(teaser)

      expect(screen.getByRole('link')).toHaveClass(
        'relative',
        'rounded-[inherit]',
        'focus-visible:focus-ring-overlay'
      )
    }
  )
})
