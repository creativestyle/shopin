import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { HorizontalScroller } from '../horizontal-scroller'

describe('HorizontalScroller', () => {
  it('shows correct button states when content is wider than container', async () => {
    // Mock the scroll container properties
    Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
      configurable: true,
      value: 0,
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      value: 100, // Content width is wider than container
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      value: 50, // Container width is narrower than content
    })

    render(
      <HorizontalScroller>
        <div>Wide content</div>
      </HorizontalScroller>
    )

    // Wait for the component to update after the useEffect runs
    await waitFor(() => {
      const buttons = screen.getAllByRole('button', { hidden: true })
      expect(buttons).toHaveLength(2)
    })

    const [leftButton, rightButton] = screen.getAllByRole('button', {
      hidden: true,
    })

    expect(leftButton).toHaveAttribute('aria-hidden', 'true')
    expect(rightButton).not.toHaveAttribute('aria-hidden')
  })

  it('hides both buttons when content fits in container', async () => {
    // Mock the scroll container properties for narrow content
    Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
      configurable: true,
      value: 0,
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      value: 50, // Content width is narrower than container
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      value: 100, // Container width is wider than content
    })

    render(
      <HorizontalScroller>
        <div>Narrow content</div>
      </HorizontalScroller>
    )

    // Wait for the component to update after the useEffect runs
    await waitFor(() => {
      const buttons = screen.getAllByRole('button', { hidden: true })
      expect(buttons).toHaveLength(2)
    })

    const [leftButton, rightButton] = screen.getAllByRole('button', {
      hidden: true,
    })

    expect(leftButton).toHaveAttribute('aria-hidden', 'true')
    expect(rightButton).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows only left button when scrolled to the right', async () => {
    // Mock the scroll container properties for scrolled state
    Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
      configurable: true,
      value: 90, // Scrolled almost to the end
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      value: 100, // Content width is wider than container
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      value: 50, // Container width is narrower than content
    })

    render(
      <HorizontalScroller>
        <div>Wide content</div>
      </HorizontalScroller>
    )

    // Wait for the component to update after the useEffect runs
    await waitFor(() => {
      const buttons = screen.getAllByRole('button', { hidden: true })
      expect(buttons).toHaveLength(2)
    })

    const [leftButton, rightButton] = screen.getAllByRole('button', {
      hidden: true,
    })

    expect(leftButton).not.toHaveAttribute('aria-hidden')
    expect(rightButton).toHaveAttribute('aria-hidden', 'true')
  })

  it('scrolls when buttons are clicked', async () => {
    // Mock scrollTo method
    const mockScrollTo = jest.fn()

    Object.defineProperty(Element.prototype, 'scrollTo', {
      value: mockScrollTo,
      writable: true,
    })

    // Mock scroll container properties for scrolling test
    Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
      configurable: true,
      value: 0,
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      value: 100, // Content width is wider than container
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      value: 50, // Container width is narrower than content
    })

    render(
      <HorizontalScroller>
        <div>Wide content</div>
      </HorizontalScroller>
    )

    // Wait for buttons to be rendered
    await waitFor(() => {
      const buttons = screen.getAllByRole('button', { hidden: true })
      expect(buttons).toHaveLength(2)
    })

    const [leftButton, rightButton] = screen.getAllByRole('button', {
      hidden: true,
    })

    fireEvent.click(rightButton)
    fireEvent.click(leftButton)

    expect(mockScrollTo).toHaveBeenCalledTimes(2)
  })

  describe('scrolling with a button', () => {
    const scrollTo = jest.fn()

    beforeEach(() => {
      Element.prototype.scrollTo = scrollTo
      Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
        configurable: true,
        value: 0,
      })
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        value: 100,
      })
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        value: 50,
      })
    })

    afterEach(() => {
      scrollTo.mockClear()
      Reflect.deleteProperty(window, 'matchMedia')
    })

    const scrollRight = async () => {
      render(
        <HorizontalScroller>
          <div>Wide content</div>
        </HorizontalScroller>
      )
      fireEvent.click(
        await screen.findByRole('button', { name: 'common.scrollRight' })
      )
    }

    it('scrolls smoothly by default', async () => {
      await scrollRight()

      expect(scrollTo).toHaveBeenCalledWith({ left: 200, behavior: 'smooth' })
    })

    it('scrolls at once when the user asks for reduced motion', async () => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: (query: string) => ({
          matches: query === '(prefers-reduced-motion: reduce)',
        }),
      })

      await scrollRight()

      expect(scrollTo).toHaveBeenCalledWith({ left: 200, behavior: 'auto' })
    })
  })

  describe('focus on a button that hides at its end', () => {
    let scrollLeft = 0
    let scrollWidth = 300

    beforeEach(() => {
      scrollLeft = 0
      scrollWidth = 300
      Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
        configurable: true,
        get: () => scrollLeft,
      })
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        get: () => scrollWidth,
      })
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        value: 100,
      })
      Element.prototype.scrollTo = function (
        this: Element,
        options?: ScrollToOptions | number
      ) {
        scrollLeft = (options as ScrollToOptions).left ?? 0
        this.dispatchEvent(new Event('scroll'))
      } as Element['scrollTo']
    })

    const focusScrollRight = async () => {
      render(
        <HorizontalScroller>
          <div>Wide content</div>
        </HorizontalScroller>
      )
      const right = await screen.findByRole('button', {
        name: 'common.scrollRight',
      })
      right.focus()
      return right
    }

    it('moves to the other button once the list reaches its end', async () => {
      const right = await focusScrollRight()

      fireEvent.click(right)

      const left = await screen.findByRole('button', {
        name: 'common.scrollLeft',
      })
      await waitFor(() => expect(left).toHaveFocus())
      expect(right).toHaveAttribute('aria-hidden', 'true')
    })

    it('moves to the list when neither button scrolls any more', async () => {
      await focusScrollRight()

      scrollWidth = 100
      fireEvent(window, new Event('resize'))

      await waitFor(() =>
        expect(screen.getByText('Wide content').parentElement).toHaveFocus()
      )
    })
  })
})
