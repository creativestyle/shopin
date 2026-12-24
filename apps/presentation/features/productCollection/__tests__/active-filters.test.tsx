import type { ReactElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import type { Facet } from '@core/contracts/product-collection/facet'
import { ActiveFilters } from '../components/active-filters'
import { LISTING_HEADING_ID } from '../listing-heading'

let search = ''
const push = jest.fn()
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push }),
  usePathname: () => '/c/shirts',
}))

const FACETS: Facet[] = [
  {
    name: 'color',
    label: 'Color',
    displayType: 'color',
    terms: [
      { term: 'red', label: 'Red', count: 1 },
      { term: 'blue', label: 'Blue', count: 1 },
    ],
  },
]

const filtersParam = (selected: Record<string, string[]>) =>
  `filters=${encodeURIComponent(JSON.stringify(selected))}`

function Listing() {
  return (
    <>
      <h1
        id={LISTING_HEADING_ID}
        tabIndex={-1}
      >
        Shirts
      </h1>
      <input aria-label='elsewhere' />
      <ActiveFilters facets={FACETS} />
    </>
  )
}

const chip = (label: string) =>
  screen.getByText(label).closest('button') as HTMLButtonElement
const clearAll = () =>
  screen.getByRole('button', { name: 'productCollection.filters.clearAll' })

/** Focuses and presses `button`, then renders the listing of the URL it leads to. */
function press(
  button: HTMLElement,
  nextSearch: string,
  rerender: (ui: ReactElement) => void
) {
  button.focus()
  fireEvent.click(button)
  search = nextSearch
  rerender(<Listing />)
}

beforeEach(() => {
  push.mockClear()
})

describe('ActiveFilters chips', () => {
  it('shows a chip per value of a filters parameter given once', () => {
    search = filtersParam({ color: ['red', 'blue'] })
    render(<Listing />)
    expect(chip('Color: Red')).toBeInTheDocument()
    expect(chip('Color: Blue')).toBeInTheDocument()
  })

  it('shows no chip for a repeated filters parameter, which the listing ignores', () => {
    const red = filtersParam({ color: ['red'] })
    search = `${red}&${red}`
    render(<Listing />)
    expect(screen.queryByText('Color: Red')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows one chip for a value given twice', () => {
    search = filtersParam({ color: ['red', 'red'] })
    render(<Listing />)
    expect(screen.getAllByText('Color: Red')).toHaveLength(1)
  })
})

describe('ActiveFilters focus', () => {
  it('moves focus to the next chip once the removed one is gone', () => {
    search = filtersParam({ color: ['red', 'blue'] })
    const { rerender } = render(<Listing />)

    press(chip('Color: Red'), filtersParam({ color: ['blue'] }), rerender)

    expect(push).toHaveBeenCalledWith(
      `/c/shirts?${filtersParam({ color: ['blue'] })}`
    )
    expect(chip('Color: Blue')).toHaveFocus()
  })

  it('moves focus to the chip before when the last one is removed', () => {
    search = filtersParam({ color: ['red', 'blue'] })
    const { rerender } = render(<Listing />)

    press(chip('Color: Blue'), filtersParam({ color: ['red'] }), rerender)

    expect(chip('Color: Red')).toHaveFocus()
  })

  it('moves focus to the listing heading when no chip is left', () => {
    search = filtersParam({ color: ['red'] })
    const { rerender } = render(<Listing />)

    press(chip('Color: Red'), '', rerender)

    expect(screen.getByRole('heading', { name: 'Shirts' })).toHaveFocus()
  })

  it('moves focus to the listing heading after clearing all filters', () => {
    search = filtersParam({ color: ['red', 'blue'] })
    const { rerender } = render(<Listing />)

    press(clearAll(), '', rerender)

    expect(push).toHaveBeenCalledWith('/c/shirts')
    expect(screen.getByRole('heading', { name: 'Shirts' })).toHaveFocus()
  })

  it.each([
    [
      'the next chip',
      filtersParam({ color: ['red', 'blue'] }),
      filtersParam({ color: ['blue'] }),
    ],
    ['the listing heading', filtersParam({ color: ['red'] }), ''],
  ])(
    'moves focus to %s without scrolling the listing',
    (_target, before, after) => {
      search = before
      const { rerender } = render(<Listing />)
      const red = chip('Color: Red')
      red.focus()
      fireEvent.click(red)
      const focus = jest.spyOn(HTMLElement.prototype, 'focus')

      search = after
      rerender(<Listing />)

      expect(focus).toHaveBeenCalledTimes(1)
      expect(focus).toHaveBeenCalledWith({ preventScroll: true })
      focus.mockRestore()
    }
  )

  it('leaves focus where the shopper moved it while the listing loaded', () => {
    search = filtersParam({ color: ['red', 'blue'] })
    const { rerender } = render(<Listing />)

    const red = chip('Color: Red')
    red.focus()
    fireEvent.click(red)
    screen.getByRole('textbox', { name: 'elsewhere' }).focus()
    search = filtersParam({ color: ['blue'] })
    rerender(<Listing />)

    expect(screen.getByRole('textbox', { name: 'elsewhere' })).toHaveFocus()
  })
})
