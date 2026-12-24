import { act, fireEvent, render, screen } from '@testing-library/react'
import type { CartResponse } from '@core/contracts/cart/cart'
import { CartPreview } from '../cart-preview'
import { cartWithTwoLines } from '@/test-utils/cart'
import { stubObservers } from '@/test-utils/observers'

let mockIsDesktop = true
jest.mock('@/hooks/use-media-query', () => ({
  useMediaQuery: (query: string) =>
    query === '(min-width: 1024px)' && mockIsDesktop,
}))
// The control is under test here: a line is only its name
jest.mock('../components/cart-item/cart-item-compact', () => ({
  CartItemCompact: ({ item }: { item: { name: string } }) => <p>{item.name}</p>,
}))
jest.mock('../components/cart-summary', () => ({ CartSummary: () => null }))

let endInView = false
const observers = new Set<() => void>()

/** Reports whether the end of the list is in view on observe, as a browser does, and again on each scroll. */
const scrollObserver = (
  callback: (entries: { isIntersecting: boolean }[]) => void
) => {
  const report = () => callback([{ isIntersecting: endInView }])
  return {
    observe: () => {
      observers.add(report)
      report()
    },
    disconnect: () => observers.delete(report),
  }
}

function scroll(to: 'end' | 'top') {
  endInView = to === 'end'
  act(() => observers.forEach((report) => report()))
}

let lineCount = 0
const newLine = () => ({
  ...cartWithTwoLines.lineItems[1],
  id: `line-${++lineCount}`,
})
// New line ids each time: the lines one test has seen are still known in the next
const cartOfFour = (): CartResponse => ({
  ...cartWithTwoLines,
  lineItems: Array.from({ length: 4 }, newLine),
})
const summary = (cart: CartResponse) => (
  <CartPreview
    cart={cart}
    scrollable
  />
)
const scrollHint = { name: 'cart.addToCartModal.moreProducts' }
const expand = () => press('cart.moreProductsCount')

/** Presses a button that has focus, as a keyboard shopper does; `fireEvent.click` alone moves no focus. */
function press(name: string) {
  const button = screen.getByRole('button', { name })
  button.focus()
  fireEvent.click(button)
}

function expectAllLinesAndNoControl() {
  expect(screen.getAllByText('Mug')).toHaveLength(4)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
}

beforeAll(() => {
  stubObservers()
  globalThis.IntersectionObserver = jest.fn(scrollObserver) as never
  // jsdom has no layout. Only from 1024 px has the list box a height limit, so only there is the list taller than it
  jest
    .spyOn(Element.prototype, 'scrollHeight', 'get')
    .mockImplementation(() => (mockIsDesktop ? 900 : 0))
  Element.prototype.scrollTo = jest.fn()
})

beforeEach(() => {
  endInView = false
  mockIsDesktop = true
})

describe('CartPreview: the "more products" control in the checkout summary', () => {
  it('from 1024 px goes once every line was in view and stays gone after scrolling back up', () => {
    render(summary(cartOfFour()))
    expand()
    expect(screen.getByRole('button', scrollHint)).toBeInTheDocument()

    scroll('end')
    scroll('top')

    expectAllLinesAndNoControl()
  })

  it('below 1024 px never shows: the list has no height limit and shows every line', () => {
    mockIsDesktop = false
    render(summary(cartOfFour()))

    expectAllLinesAndNoControl()
  })

  it('measures "in view" against the window, not the list box, which has no height limit below 1024 px', () => {
    mockIsDesktop = false
    render(summary(cartOfFour()))

    expect(IntersectionObserver).toHaveBeenLastCalledWith(
      expect.any(Function),
      expect.objectContaining({ root: null })
    )
  })

  it('does not count the end of the collapsed list as every line seen', () => {
    endInView = true
    render(summary(cartOfFour()))
    expect(screen.getAllByText('Mug')).toHaveLength(2)

    endInView = false
    expand()

    expect(screen.getByRole('button', scrollHint)).toBeInTheDocument()
  })

  it('comes back for a line added after every line was seen', () => {
    const cart = cartOfFour()
    const { rerender } = render(summary(cart))
    expand()
    scroll('end')
    expectAllLinesAndNoControl()

    endInView = false
    rerender(summary({ ...cart, lineItems: [...cart.lineItems, newLine()] }))

    expect(screen.getByRole('button', scrollHint)).toBeInTheDocument()
  })

  it('stays gone when the window grows past 1024 px and on the next checkout step', () => {
    mockIsDesktop = false
    const cart = cartOfFour()
    const { rerender, unmount } = render(summary(cart))
    scroll('end')

    mockIsDesktop = true
    rerender(summary(cart))
    expectAllLinesAndNoControl()

    unmount()
    endInView = false
    render(summary(cart))
    expectAllLinesAndNoControl()
  })
})

describe('CartPreview: focus and the list box in the checkout summary', () => {
  it('hands focus to the first line the count button reveals', () => {
    render(summary(cartOfFour()))

    expand()

    expect(screen.getAllByText('Mug')[2].parentElement).toHaveFocus()
  })

  it('hands focus to the list box before the scroll button goes', () => {
    render(summary(cartOfFour()))
    expand()

    press(scrollHint.name)
    scroll('end')

    expectAllLinesAndNoControl()
    expect(screen.getByRole('region')).toHaveFocus()
  })

  it('leaves focus where it was when the shopper scrolls without a press', () => {
    render(
      <>
        <input />
        {summary(cartOfFour())}
      </>
    )
    expand()
    screen.getByRole('textbox').focus()

    scroll('end')

    expectAllLinesAndNoControl()
    expect(screen.getByRole('textbox')).toHaveFocus()
  })

  it('from 1024 px the list box is a named region the keyboard can reach and scroll', () => {
    render(summary(cartOfFour()))

    expect(
      screen.getByRole('region', { name: 'common.products' })
    ).toHaveAttribute('tabindex', '0')
  })

  it('below 1024 px, where nothing scrolls, the list box is no region and no tab stop', () => {
    mockIsDesktop = false
    const { container } = render(summary(cartOfFour()))

    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(container.querySelector('[tabindex="0"]')).not.toBeInTheDocument()
  })
})
