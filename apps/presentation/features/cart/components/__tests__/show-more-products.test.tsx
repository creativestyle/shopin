import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { stubObservers } from '@/test-utils/observers'
import { ShowMoreProducts } from '../show-more-products'

const LIST_HEIGHT = 500

/** A list taller than its box, its end not in view: the button offers the rest. */
function OverflowingList() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  return (
    <>
      <div ref={scrollRef}>
        <div ref={sentinelRef} />
      </div>
      <ShowMoreProducts
        scrollRef={scrollRef}
        sentinelRef={sentinelRef}
      />
    </>
  )
}

describe('ShowMoreProducts', () => {
  const scrollTo = jest.fn()

  beforeAll(stubObservers)

  beforeEach(() => {
    Element.prototype.scrollTo = scrollTo
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      value: LIST_HEIGHT,
    })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      value: 100,
    })
  })

  afterEach(() => {
    scrollTo.mockClear()
    Reflect.deleteProperty(window, 'matchMedia')
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  })

  const showMore = async () => {
    render(<OverflowingList />)
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'cart.addToCartModal.moreProducts',
      })
    )
  }

  it('scrolls the list smoothly to its end by default', async () => {
    await showMore()

    expect(scrollTo).toHaveBeenCalledWith({
      top: LIST_HEIGHT,
      behavior: 'smooth',
    })
  })

  it('scrolls at once when the user asks for reduced motion', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      }),
    })

    await showMore()

    expect(scrollTo).toHaveBeenCalledWith({
      top: LIST_HEIGHT,
      behavior: 'auto',
    })
  })
})
