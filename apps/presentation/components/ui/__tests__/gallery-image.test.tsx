import { screen, fireEvent } from '@testing-library/react'
import { GalleryImage } from '@/components/ui/gallery-image'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

describe('GalleryImage', () => {
  it('calls onZoom when clicked and when pressing Enter', () => {
    const onZoom = jest.fn()
    renderInLocale(
      <GalleryImage
        src='/img.jpg'
        alt='alt'
        onZoom={onZoom}
      />,
      'en'
    )

    const container = screen.getByRole('button')
    fireEvent.click(container)
    expect(onZoom).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(container, { key: 'Enter' })
    expect(onZoom).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['en', 'Open image in lightbox'],
    ['de', 'Bild in Großansicht öffnen'],
  ] as const)('names the zoom button in %s', async (locale, name) => {
    const { container } = renderInLocale(
      <GalleryImage
        src='/img.jpg'
        alt='Red dress'
        onZoom={jest.fn()}
      />,
      locale
    )

    expect(screen.getByRole('button', { name })).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})
