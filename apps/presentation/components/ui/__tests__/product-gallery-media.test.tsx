import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ImgHTMLAttributes } from 'react'
import type { ProductGalleryMedia } from '@core/contracts/product/product-gallery'
import { ProductGallery } from '@/components/ui/product-gallery'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'
import enUS from '@core/i18n/en-US.json'

jest.unmock('next-intl')

const { NextIntlClientProvider } =
  jest.requireActual<typeof import('next-intl')>('next-intl')

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })),
})
Element.prototype.scrollTo = jest.fn()

/* eslint-disable @next/next/no-img-element -- Mock for testing */
jest.mock('next/image', () => {
  const MockNextImage = ({
    fill: _fill,
    preload: _preload,
    ...props
  }: ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean
    preload?: boolean
  }) => (
    <img
      alt={props.alt ?? ''}
      {...props}
    />
  )
  MockNextImage.displayName = 'MockNextImage'
  return MockNextImage
})
/* eslint-enable @next/next/no-img-element */

const MEDIA: ProductGalleryMedia[] = [
  { type: 'image', src: '/front.jpg', alt: 'Table, front' },
  {
    type: 'video',
    src: '/table.webm',
    poster: '/table-poster.jpg',
    alt: 'Table turning',
    captionsUrl: '/table.vtt',
  },
  { type: 'image', src: '/top.jpg', alt: 'Table, from above' },
  { type: 'spin', frames: ['/spin-1.svg', '/spin-2.svg'], alt: 'Table' },
  { type: 'image', src: '/side.jpg', alt: 'Table, side' },
]

function renderGallery(
  media: ProductGalleryMedia[] = MEDIA,
  initialVisible = media.length
) {
  return renderInLocale(
    <ProductGallery
      media={media}
      initialVisible={initialVisible}
    />,
    'en'
  )
}

const carousel = () => within(screen.getByTestId('gallery-carousel'))
const grid = () => within(screen.getByTestId('gallery-grid'))

const precedes = (a: HTMLElement, b: HTMLElement) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

const images = (count: number): ProductGalleryMedia[] =>
  Array.from({ length: count }, (_, i) => ({
    type: 'image',
    src: `/${i + 1}.jpg`,
    alt: `Table ${i + 1}`,
  }))

describe('ProductGallery media', () => {
  it.each([
    ['the phone carousel', carousel],
    ['the desktop grid', grid],
  ])(
    'shows images, the video and the 360° view in the order of the list in %s',
    (_, scope) => {
      renderGallery()

      const tiles = [
        scope().getByRole('img', { name: 'Table, front' }),
        scope().getByLabelText('Table turning'),
        scope().getByRole('img', { name: 'Table, from above' }),
        scope().getByRole('img', { name: 'Table' }),
        scope().getByRole('img', { name: 'Table, side' }),
      ]
      tiles.slice(1).forEach((tile, i) => {
        expect(precedes(tiles[i]!, tile)).toBe(true)
      })
    }
  )

  it('plays the video in place with controls, its poster and captions', () => {
    renderGallery()

    const video = carousel().getByLabelText('Table turning')
    expect(video.tagName).toBe('VIDEO')
    expect(video).toHaveAttribute('controls')
    expect(video).toHaveAttribute('poster', '/table-poster.jpg')
    expect(video).toHaveAttribute('src', '/table.webm')
    expect(video).toHaveAttribute('preload', 'none')
    expect(video.querySelector('track')).toHaveAttribute('kind', 'captions')
  })

  it('opens the 360° view in place', async () => {
    const user = userEvent.setup()
    renderGallery()

    await user.click(carousel().getByRole('button', { name: 'Open 360° view' }))

    expect(
      carousel().getByRole('slider', { name: '360° view: Table' })
    ).toHaveFocus()
  })

  it('closes an opened 360° view when its frames change, as on a variant switch', async () => {
    const user = userEvent.setup()
    const { rerender } = renderGallery()
    await user.click(carousel().getByRole('button', { name: 'Open 360° view' }))
    await user.keyboard('{End}')

    const otherVariant = MEDIA.map((item) =>
      item.type === 'spin'
        ? { ...item, frames: ['/other-1.svg', '/other-2.svg', '/other-3.svg'] }
        : item
    )
    rerender(
      <NextIntlClientProvider
        locale='en'
        messages={enUS}
      >
        <ProductGallery
          media={otherVariant}
          initialVisible={otherVariant.length}
        />
      </NextIntlClientProvider>
    )

    expect(carousel().queryByRole('slider')).toBeNull()
    expect(carousel().getByRole('img', { name: 'Table' })).toHaveAttribute(
      'src',
      '/other-1.svg'
    )
  })

  it('gives another video a new player, as on a variant switch', () => {
    const { rerender } = renderGallery()
    const before = carousel().getByLabelText('Table turning')

    const otherVariant = MEDIA.map((item) =>
      item.type === 'video' ? { ...item, src: '/other-table.webm' } : item
    )
    rerender(
      <NextIntlClientProvider
        locale='en'
        messages={enUS}
      >
        <ProductGallery
          media={otherVariant}
          initialVisible={otherVariant.length}
        />
      </NextIntlClientProvider>
    )

    const after = carousel().getByLabelText('Table turning')
    expect(after).not.toBe(before)
    expect(after).toHaveAttribute('src', '/other-table.webm')
  })

  it('names each image tile after its image', () => {
    renderGallery()

    expect(
      grid()
        .getAllByRole('button', { name: /^Open image in lightbox/ })
        .map((tile) => tile.getAttribute('aria-label'))
    ).toEqual([
      'Open image in lightbox: Table, front',
      'Open image in lightbox: Table, from above',
      'Open image in lightbox: Table, side',
    ])
  })

  it('opens the lightbox on the image clicked, with the images only', async () => {
    const user = userEvent.setup()
    renderGallery()

    await user.click(
      carousel().getByRole('button', {
        name: 'Open image in lightbox: Table, from above',
      })
    )

    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('button', { pressed: true })).toHaveAccessibleName(
      /Table, from above/
    )
    expect(dialog.queryByLabelText('Table turning')).toBeNull()
    expect(dialog.queryByRole('img', { name: 'Table' })).toBeNull()
  })

  it('previews a video or 360° view below Load more as a still, never a player', () => {
    renderGallery(
      [
        ...images(2),
        { type: 'video', src: '/table.webm', alt: 'Table turning' },
        { type: 'spin', frames: ['/spin-1.svg', '/spin-2.svg'], alt: 'Table' },
      ],
      2
    )

    const video = grid().getByLabelText('Table turning')
    expect(video).not.toHaveAttribute('controls')
    expect(video).toHaveAttribute('preload', 'metadata')
    expect(grid().getByRole('img', { name: 'Table' })).toHaveAttribute(
      'src',
      '/spin-1.svg'
    )
    expect(grid().queryByRole('button', { name: 'Open 360° view' })).toBeNull()
  })

  it("previews a video with a poster as its poster's image", () => {
    renderGallery([...images(2), MEDIA[1]!], 2)

    expect(grid().queryByLabelText('Table turning')).toBeNull()
    expect(grid().getByRole('img', { name: 'Table turning' })).toHaveAttribute(
      'src',
      '/table-poster.jpg'
    )
  })

  it('moves the focus to the first tile Load more shows', async () => {
    const user = userEvent.setup()
    renderGallery(images(8), 6)

    grid().getByRole('button', { name: 'Load more photos' }).focus()
    await user.keyboard('{Enter}')

    expect(
      grid().getByRole('button', { name: 'Open image in lightbox: Table 7' })
    ).toHaveFocus()
  })

  it('moves the focus to a video Load more shows first', async () => {
    const user = userEvent.setup()
    renderGallery([...images(2), MEDIA[1]!], 2)

    grid().getByRole('button', { name: 'Load more photos' }).focus()
    await user.keyboard('{Enter}')

    expect(grid().getByLabelText('Table turning')).toHaveFocus()
  })

  it('has no axe violations', async () => {
    const { container } = renderGallery()

    await expectNoAxeViolations(container)
  })
})
