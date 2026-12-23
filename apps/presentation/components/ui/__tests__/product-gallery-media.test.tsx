import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ImgHTMLAttributes } from 'react'
import type { ProductGalleryMedia } from '@core/contracts/product/product-gallery'
import { ProductGallery } from '@/components/ui/product-gallery'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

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

function renderGallery(media: ProductGalleryMedia[] = MEDIA) {
  return renderInLocale(
    <ProductGallery
      media={media}
      initialVisible={media.length}
    />,
    'en'
  )
}

/** The first copy of each tile, the carousel's: the grid repeats them and CSS hides one of the two */
const first = <T extends HTMLElement>(elements: T[]) => elements[0]!

const precedes = (a: HTMLElement, b: HTMLElement) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('ProductGallery media', () => {
  it('shows images, the video and the 360° view in the order of the list', () => {
    renderGallery()

    const tiles = [
      first(screen.getAllByRole('img', { name: 'Table, front' })),
      first(screen.getAllByLabelText('Table turning')),
      first(screen.getAllByRole('img', { name: 'Table, from above' })),
      first(screen.getAllByRole('img', { name: 'Table' })),
      first(screen.getAllByRole('img', { name: 'Table, side' })),
    ]
    tiles.slice(1).forEach((tile, i) => {
      expect(precedes(tiles[i]!, tile)).toBe(true)
    })
  })

  it('plays the video in place with controls, its poster and captions', () => {
    renderGallery()

    const video = first(screen.getAllByLabelText('Table turning'))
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

    await user.click(
      first(screen.getAllByRole('button', { name: 'Open 360° view' }))
    )

    expect(
      screen.getByRole('slider', { name: '360° view: Table' })
    ).toHaveFocus()
  })

  it('opens the lightbox on the image clicked, with the images only', async () => {
    const user = userEvent.setup()
    renderGallery()

    // The carousel's second image, after the video
    const [, secondImage] = screen.getAllByRole('button', {
      name: 'Open image in lightbox',
    })
    await user.click(secondImage!)

    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('button', { pressed: true })).toHaveAccessibleName(
      /Table, from above/
    )
    expect(dialog.queryByLabelText('Table turning')).toBeNull()
    expect(dialog.queryByRole('img', { name: 'Table' })).toBeNull()
  })

  it('leaves out an item of an unknown type and still works', async () => {
    const user = userEvent.setup()
    const { container } = renderGallery([
      { type: 'model', src: '/table.glb', alt: 'Table model' },
      ...MEDIA,
    ] as unknown as ProductGalleryMedia[])

    expect(screen.queryByText(/Table model/)).toBeNull()
    expect(container.querySelector('[src="/table.glb"]')).toBeNull()
    await user.click(
      first(screen.getAllByRole('button', { name: 'Open image in lightbox' }))
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('has no axe violations', async () => {
    const { container } = renderGallery()

    await expectNoAxeViolations(container)
  })
})
