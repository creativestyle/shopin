import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ImgHTMLAttributes } from 'react'
import { GallerySpin } from '@/components/ui/gallery-spin'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'

jest.unmock('next-intl')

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

beforeAll(() => {
  // jsdom has no pointer events or pointer capture, which dragging uses
  window.PointerEvent ??= class extends MouseEvent {
    pointerId: number
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 1
    }
  } as unknown as typeof PointerEvent
  Element.prototype.setPointerCapture ??= () => undefined
})

const FRAMES = ['/spin-1.svg', '/spin-2.svg', '/spin-3.svg', '/spin-4.svg']

function renderSpin(locale: TestLocale = 'en') {
  return renderInLocale(
    <GallerySpin
      frames={FRAMES}
      alt='Metal table'
    />,
    locale
  )
}

async function openSpin(locale: TestLocale = 'en') {
  const user = userEvent.setup()
  const rendered = renderSpin(locale)
  await user.click(screen.getByRole('button', { name: /360/ }))
  return { ...rendered, user, slider: screen.getByRole('slider') }
}

/** The frame on show: every other one is hidden */
const shownFrame = (container: HTMLElement) =>
  [...container.querySelectorAll('img')]
    .filter((img) => !img.classList.contains('invisible'))
    .map((img) => img.getAttribute('src'))

describe('GallerySpin', () => {
  it('shows its first frame, named, and a button to open it', async () => {
    const { container } = renderSpin()

    expect(screen.getByRole('img', { name: 'Metal table' })).toHaveAttribute(
      'src',
      FRAMES[0]
    )
    expect(
      screen.getByRole('button', { name: 'Open 360° view' })
    ).toBeInTheDocument()
    expect(screen.queryByRole('slider')).toBeNull()
    await expectNoAxeViolations(container)
  })

  it('opens in place as a named slider with instructions, and takes the focus', async () => {
    const { container, slider } = await openSpin()

    expect(slider).toHaveFocus()
    expect(slider).toHaveAccessibleName('360° view: Metal table')
    expect(slider).toHaveAccessibleDescription(
      'Drag or use the arrow keys to turn'
    )
    expect(slider).toHaveAttribute('aria-valuenow', '1')
    expect(slider).toHaveAttribute('aria-valuetext', 'Turned 0°')
    expect(shownFrame(container)).toEqual([FRAMES[0]])
    await expectNoAxeViolations(container)
  })

  it('turns with the arrow keys, all the way round, and jumps with Home and End', async () => {
    const { container, slider, user } = await openSpin()

    await user.keyboard('{ArrowRight}')
    expect(slider).toHaveAttribute('aria-valuetext', 'Turned 90°')
    expect(shownFrame(container)).toEqual([FRAMES[1]])

    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(slider).toHaveAttribute('aria-valuenow', '4')
    expect(shownFrame(container)).toEqual([FRAMES[3]])

    await user.keyboard('{ArrowUp}')
    expect(slider).toHaveAttribute('aria-valuenow', '1')

    await user.keyboard('{End}')
    expect(slider).toHaveAttribute('aria-valuenow', '4')
    await user.keyboard('{Home}')
    expect(slider).toHaveAttribute('aria-valuenow', '1')
  })

  it('turns with its buttons, for a pointer that cannot drag', async () => {
    const { slider, user } = await openSpin()

    await user.click(screen.getByRole('button', { name: 'Turn right' }))
    await user.click(screen.getByRole('button', { name: 'Turn right' }))
    expect(slider).toHaveAttribute('aria-valuenow', '3')

    await user.click(screen.getByRole('button', { name: 'Turn left' }))
    expect(slider).toHaveAttribute('aria-valuenow', '2')
  })

  it('announces the angle of a turn by button, where the focus stays on the button', async () => {
    const { container, user } = await openSpin()
    const announcement = container.querySelector('[aria-live="polite"]')
    expect(announcement).toBeEmptyDOMElement()

    await user.keyboard('{ArrowRight}')
    expect(announcement).toBeEmptyDOMElement()

    await user.click(screen.getByRole('button', { name: 'Turn right' }))
    expect(announcement).toHaveTextContent('Turned 180°')
    await user.click(screen.getByRole('button', { name: 'Turn left' }))
    expect(announcement).toHaveTextContent('Turned 90°')
  })

  it('turns once on a drag across its whole width', async () => {
    const { slider } = await openSpin()
    Object.defineProperty(slider, 'clientWidth', { value: 400 })

    fireEvent.pointerDown(slider, { clientX: 100, pointerId: 1 })
    fireEvent.pointerMove(slider, { clientX: 300, pointerId: 1 })
    expect(slider).toHaveAttribute('aria-valuenow', '3')

    fireEvent.pointerMove(slider, { clientX: 500, pointerId: 1 })
    expect(slider).toHaveAttribute('aria-valuenow', '1')

    fireEvent.pointerUp(slider, { clientX: 500, pointerId: 1 })
    fireEvent.pointerMove(slider, { clientX: 200, pointerId: 1 })
    expect(slider).toHaveAttribute('aria-valuenow', '1')
  })

  it('never turns on its own', async () => {
    const { slider } = await openSpin()
    jest.useFakeTimers()
    try {
      act(() => jest.advanceTimersByTime(10_000))
      expect(slider).toHaveAttribute('aria-valuenow', '1')
    } finally {
      jest.useRealTimers()
    }
  })

  it('speaks German in de', async () => {
    const { slider } = await openSpin('de')

    expect(slider).toHaveAccessibleName('360°-Ansicht: Metal table')
    expect(slider).toHaveAccessibleDescription(
      'Zum Drehen ziehen oder die Pfeiltasten nutzen'
    )
    expect(
      screen.getByRole('button', { name: 'Nach rechts drehen' })
    ).toBeInTheDocument()
  })
})
