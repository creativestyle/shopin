import { render, waitFor } from '@testing-library/react'
import { GalleryDialog } from '@/components/ui/gallery-dialog'

import type { ImgHTMLAttributes } from 'react'

/* eslint-disable @next/next/no-img-element -- Mock for testing */
jest.mock('next/image', () => {
  const MockNextImage = (props: ImgHTMLAttributes<HTMLImageElement>) => (
    <img
      alt={props.alt ?? ''}
      {...props}
    />
  )
  MockNextImage.displayName = 'MockNextImage'
  return MockNextImage
})
/* eslint-enable @next/next/no-img-element */

const images = Array.from({ length: 4 }, (_, i) => ({
  src: `/image-${i}.jpg`,
  alt: `Image ${i}`,
}))

/** A browser whose user asks for reduced motion, or not. */
function preferReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  })
}

describe('GalleryDialog opened at an image after the first', () => {
  const scrollTo = jest.fn()

  beforeEach(() => {
    Element.prototype.scrollTo = scrollTo
  })

  afterEach(() => {
    scrollTo.mockClear()
    Reflect.deleteProperty(window, 'matchMedia')
  })

  const openAtSecondImage = async () => {
    render(
      <GalleryDialog
        images={images}
        startIndex={1}
        isOpen
        onClose={jest.fn()}
      />
    )
    await waitFor(() => expect(scrollTo).toHaveBeenCalled())
  }

  it('slides smoothly to that image by default', async () => {
    preferReducedMotion(false)

    await openAtSecondImage()

    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'smooth' })
    )
  })

  it('shows that image without sliding when the user asks for reduced motion', async () => {
    preferReducedMotion(true)

    await openAtSecondImage()

    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'auto' })
    )
    expect(scrollTo).not.toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'smooth' })
    )
  })
})
