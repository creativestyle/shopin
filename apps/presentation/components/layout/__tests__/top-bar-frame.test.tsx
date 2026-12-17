import { act, render, screen } from '@testing-library/react'
import { TopBarFrame } from '../top-bar-frame'

type FakeViewport = EventTarget & {
  offsetTop: number
  height: number
  scale: number
}

const LAYOUT_HEIGHT = 800
// The visual viewport with an on-screen keyboard over the bottom 300px
const KEYBOARD_OPEN_HEIGHT = 500

const originalViewport = Object.getOwnPropertyDescriptor(
  window,
  'visualViewport'
)
const originalResizeObserver = global.ResizeObserver
const originalInnerHeight = Object.getOwnPropertyDescriptor(
  window,
  'innerHeight'
)

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  observed: Element[] = []
  disconnected = false

  constructor(readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }

  observe(target: Element) {
    this.observed.push(target)
  }

  unobserve() {}

  disconnect() {
    this.disconnected = true
  }

  resize() {
    act(() => {
      this.callback([], this as unknown as ResizeObserver)
    })
  }
}

function stubViewport(
  offsetTop: number,
  { height = KEYBOARD_OPEN_HEIGHT, scale = 1 } = {}
): FakeViewport {
  const viewport = Object.assign(new EventTarget(), {
    offsetTop,
    height,
    scale,
  })
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: viewport,
  })
  return viewport
}

function renderFrame() {
  const result = render(
    <>
      <TopBarFrame ariaLabel='Top bar'>
        <span>Message</span>
      </TopBarFrame>
      <input aria-label='Promo code' />
      <input aria-label='Email' />
      <textarea aria-label='Note' />
      <input
        type='checkbox'
        aria-label='Remember me'
      />
    </>
  )
  return { ...result, bar: screen.getByRole('complementary') }
}

/** A text field rendered outside the frame's tree, so it outlives the frame. */
function renderOutsideField(type = 'text') {
  render(
    <input
      type={type}
      aria-label='Outside field'
    />
  )
  return screen.getByLabelText('Outside field')
}

function focus(element: HTMLElement) {
  act(() => {
    element.focus()
  })
}

function blur(element: HTMLElement) {
  act(() => {
    element.blur()
  })
}

function moveViewport(viewport: FakeViewport, offsetTop: number, type: string) {
  viewport.offsetTop = offsetTop
  act(() => {
    viewport.dispatchEvent(new Event(type))
  })
}

function setLayoutHeight(height: number) {
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: height,
  })
}

function resizeViewport(viewport: FakeViewport, height: number) {
  viewport.height = height
  act(() => {
    viewport.dispatchEvent(new Event('resize'))
  })
}

describe('TopBarFrame', () => {
  beforeEach(() => {
    FakeResizeObserver.instances = []
    global.ResizeObserver =
      FakeResizeObserver as unknown as typeof ResizeObserver
    setLayoutHeight(LAYOUT_HEIGHT)
  })

  afterEach(() => {
    if (originalViewport) {
      Object.defineProperty(window, 'visualViewport', originalViewport)
    } else {
      delete (window as { visualViewport?: unknown }).visualViewport
    }
    global.ResizeObserver = originalResizeObserver
    delete (document.documentElement as { clientHeight?: number }).clientHeight
    if (originalInnerHeight) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeight)
    }
    jest.restoreAllMocks()
  })

  it('translates the bar by the viewport offset once a text field takes focus', () => {
    stubViewport(40)
    const { bar } = renderFrame()

    focus(screen.getByRole('textbox', { name: 'Promo code' }))

    expect(bar.style.transform).toBe('translateY(40px)')
  })

  it('translates the bar on mount when a text field already has focus', () => {
    stubViewport(40)
    focus(renderOutsideField())

    const { bar } = renderFrame()

    expect(bar.style.transform).toBe('translateY(40px)')
  })

  it('keeps the offset when focus moves from one text field straight to another', () => {
    stubViewport(40)
    const { bar } = renderFrame()
    focus(screen.getByRole('textbox', { name: 'Promo code' }))

    focus(screen.getByRole('textbox', { name: 'Note' }))

    expect(bar.style.transform).toBe('translateY(40px)')
  })

  it.each(['email', 'search', 'number'])(
    'counts a %s input as a keyboard field',
    (type) => {
      stubViewport(40)
      const { bar } = renderFrame()

      focus(renderOutsideField(type))

      expect(bar.style.transform).toBe('translateY(40px)')
    }
  )

  it.each([
    ['moves for a contenteditable element', true, 'translateY(40px)'],
    ['keeps still for a focusable non-editable element', false, ''],
  ])('%s', (_, editable, transform) => {
    stubViewport(40)
    const { bar } = renderFrame()
    render(
      <div
        tabIndex={0}
        aria-label='Editor'
      />
    )
    const editor = screen.getByLabelText('Editor')
    // jsdom does not implement isContentEditable
    Object.defineProperty(editor, 'isContentEditable', { value: editable })

    focus(editor)

    expect(document.activeElement).toBe(editor)
    expect(bar.style.transform).toBe(transform)
  })

  it('follows viewport scroll and resize events while a text field has focus', () => {
    const viewport = stubViewport(0)
    const { bar } = renderFrame()
    focus(screen.getByRole('textbox', { name: 'Note' }))
    expect(bar.style.transform).toBe('')

    moveViewport(viewport, 40, 'scroll')
    expect(bar.style.transform).toBe('translateY(40px)')

    moveViewport(viewport, 0, 'resize')
    expect(bar.style.transform).toBe('')
  })

  // iOS Safari reports an offset while scrolling and bouncing, with no keyboard open
  it('keeps the bar in place on a viewport offset without a focused text field', () => {
    const viewport = stubViewport(0)
    const { bar } = renderFrame()

    moveViewport(viewport, 120, 'scroll')
    expect(bar.style.transform).toBe('')

    focus(screen.getByRole('checkbox', { name: 'Remember me' }))
    moveViewport(viewport, 80, 'scroll')
    expect(bar.style.transform).toBe('')
  })

  // A hidden input never takes focus, so it is left out
  it.each([
    'button',
    'checkbox',
    'color',
    'file',
    'image',
    'radio',
    'range',
    'reset',
    'submit',
  ])('keeps the bar in place when a %s input takes focus', (type) => {
    stubViewport(40)
    const { bar } = renderFrame()
    const field = renderOutsideField(type)

    focus(field)

    expect(document.activeElement).toBe(field)
    expect(bar.style.transform).toBe('')
  })

  // Focus set from code or a hardware keyboard opens no on-screen keyboard
  it.each([
    ['a full-height viewport', LAYOUT_HEIGHT],
    ['a viewport taller than the layout (toolbars hidden)', LAYOUT_HEIGHT + 70],
    ['a viewport 10% short (iPad shortcut bar)', LAYOUT_HEIGHT * 0.9],
    ['a viewport 18% short (small window shortcut bar)', LAYOUT_HEIGHT * 0.82],
    ['a viewport just over 75% of the layout', LAYOUT_HEIGHT * 0.75 + 1],
  ])('keeps the bar in place for a focused text field with %s', (_, height) => {
    const viewport = stubViewport(40, { height })
    const { bar } = renderFrame()

    focus(screen.getByRole('textbox', { name: 'Promo code' }))
    expect(bar.style.transform).toBe('')

    moveViewport(viewport, 120, 'scroll')
    expect(bar.style.transform).toBe('')
  })

  it('translates the bar when the viewport is exactly 75% of the layout', () => {
    stubViewport(40, { height: LAYOUT_HEIGHT * 0.75 })
    const { bar } = renderFrame()

    focus(screen.getByRole('textbox', { name: 'Promo code' }))

    expect(bar.style.transform).toBe('translateY(40px)')
  })

  it('detects a keyboard under page zoom, where it measures fewer CSS pixels', () => {
    // 300% zoom: an 800px layout reads 300px, a 360px keyboard reads 120px
    setLayoutHeight(300)
    stubViewport(40, { height: 180 })
    const { bar } = renderFrame()

    focus(screen.getByRole('textbox', { name: 'Promo code' }))

    expect(bar.style.transform).toBe('translateY(40px)')
  })

  it.each([
    ['open', 1200, 800, 'translateY(40px)'],
    ['closed', 400, 380, ''],
  ])(
    'compares against the layout height, not window.innerHeight (keyboard %s)',
    (_, layoutHeight, viewportHeight, transform) => {
      // innerHeight 768 would flip both answers
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: 768,
      })
      setLayoutHeight(layoutHeight)
      stubViewport(40, { height: viewportHeight })
      const { bar } = renderFrame()

      focus(screen.getByRole('textbox', { name: 'Promo code' }))

      expect(bar.style.transform).toBe(transform)
    }
  )

  it('puts the bar back when the keyboard closes while the text field keeps focus', () => {
    const viewport = stubViewport(40)
    const { bar } = renderFrame()
    focus(screen.getByRole('textbox', { name: 'Promo code' }))
    expect(bar.style.transform).toBe('translateY(40px)')

    resizeViewport(viewport, LAYOUT_HEIGHT)

    expect(bar.style.transform).toBe('')
  })

  it('measures the keyboard in layout pixels while pinch-zoomed', () => {
    const viewport = stubViewport(40, { height: LAYOUT_HEIGHT / 2, scale: 2 })
    const { bar } = renderFrame()
    focus(screen.getByRole('textbox', { name: 'Promo code' }))
    expect(bar.style.transform).toBe('')

    resizeViewport(viewport, KEYBOARD_OPEN_HEIGHT / 2)

    expect(bar.style.transform).toBe('translateY(40px)')
  })

  it('puts the bar back when the text field loses focus', () => {
    stubViewport(40)
    const { bar } = renderFrame()
    const input = screen.getByRole('textbox', { name: 'Promo code' })
    focus(input)
    expect(bar.style.transform).toBe('translateY(40px)')

    blur(input)

    expect(bar.style.transform).toBe('')
  })

  it('puts the bar back when focus moves from a text field to a checkbox', () => {
    stubViewport(40)
    const { bar } = renderFrame()
    focus(screen.getByRole('textbox', { name: 'Email' }))
    expect(bar.style.transform).toBe('translateY(40px)')

    focus(screen.getByRole('checkbox', { name: 'Remember me' }))

    expect(bar.style.transform).toBe('')
  })

  it('ignores negative offsets', () => {
    const viewport = stubViewport(0)
    const { bar } = renderFrame()
    focus(screen.getByRole('textbox', { name: 'Promo code' }))

    moveViewport(viewport, -10, 'scroll')
    expect(bar.style.transform).toBe('')
  })

  it('resets the transform and stops listening on unmount', () => {
    const viewport = stubViewport(40)
    const outsideField = renderOutsideField()
    const { bar, unmount } = renderFrame()
    focus(outsideField)
    expect(bar.style.transform).toBe('translateY(40px)')

    unmount()
    expect(bar.style.transform).toBe('')

    blur(outsideField)
    focus(outsideField)
    expect(bar.style.transform).toBe('')

    moveViewport(viewport, 80, 'scroll')
    expect(bar.style.transform).toBe('')
  })

  it('renders without a transform when visualViewport is unavailable', () => {
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: undefined,
    })
    const { bar } = renderFrame()
    expect(bar.style.transform).toBe('')
    expect(screen.getByText('Message')).toBeInTheDocument()
  })

  describe('bar height property', () => {
    let barHeight: number

    beforeEach(() => {
      barHeight = 30
      jest
        .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.tagName === 'ASIDE' ? barHeight : 0
        })
    })

    function topBarHeight() {
      return document.documentElement.style.getPropertyValue('--top-bar-height')
    }

    it('reserves the bar height on the document on mount', () => {
      stubViewport(0)
      const { bar } = renderFrame()

      expect(topBarHeight()).toBe('30px')
      expect(FakeResizeObserver.instances[0].observed).toEqual([bar])
    })

    it('follows the bar height when its messages wrap', () => {
      stubViewport(0)
      renderFrame()

      barHeight = 48
      FakeResizeObserver.instances[0].resize()

      expect(topBarHeight()).toBe('48px')
    })

    it('reserves the bar height without visualViewport', () => {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: undefined,
      })
      renderFrame()

      expect(topBarHeight()).toBe('30px')
    })

    it('removes the property and stops observing on unmount', () => {
      stubViewport(0)
      const { unmount } = renderFrame()

      unmount()

      expect(topBarHeight()).toBe('')
      expect(FakeResizeObserver.instances[0].disconnected).toBe(true)
    })
  })
})
