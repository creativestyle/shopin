import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { Accordion } from '@/components/ui/accordion'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { stubObservers } from '@/test-utils/observers'
import { PriceRangeAccordion } from '../components/price-range-accordion'
import { useActiveFilterChips } from '../hooks/use-active-filter-chips'

let currency = 'EUR'
jest.mock('../lib/price-utils', () => ({
  ...jest.requireActual('../lib/price-utils'),
  storeCurrency: () => currency,
}))
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))

beforeAll(stubObservers)

const plain = (text: string | null) => text?.replace(/\s/g, ' ')

function renderFilter(
  range: [number, number],
  current: [number?, number?] = []
) {
  const onApply = jest.fn()
  const { container } = render(
    <Accordion
      type='single'
      defaultValue='price'
    >
      <PriceRangeAccordion
        priceRange={{ minPriceInCents: range[0], maxPriceInCents: range[1] }}
        currentPriceMin={current[0]}
        currentPriceMax={current[1]}
        onPriceRangeApply={onApply}
      />
    </Accordion>
  )
  const input = (name: string) =>
    screen.getByLabelText(
      `productCollection.filters.${name} (${currency})`
    ) as HTMLInputElement
  return { container, onApply, min: input('priceMin'), max: input('priceMax') }
}

describe('PriceRangeAccordion', () => {
  it.each([
    ['EUR', [1200, 5000], '12.00', '50.00', '0.01', '€12.00 — €50.00'],
    ['JPY', [1200, 5000], '1200', '5000', '1', '¥1,200 — ¥5,000'],
    ['KWD', [1250, 5000], '1.250', '5.000', '0.001', 'KWD 1.250 — KWD 5.000'],
  ] as const)(
    'shows a %s range in that currency, in the inputs and the heading',
    (code, range, min, max, step, heading) => {
      currency = code
      const filter = renderFilter([...range], [...range])
      expect(filter.min.value).toBe(min)
      expect(filter.max.value).toBe(max)
      expect(filter.min.step).toBe(step)
      expect(plain(screen.getByRole('button').textContent)).toContain(heading)
    }
  )

  it.each([
    ['EUR', '20.50', 2050],
    ['JPY', '2000', 2000],
    ['KWD', '2.125', 2125],
  ])(
    'reads a typed %s amount in its minor units',
    (code, typed, minorUnits) => {
      currency = code
      const { min, onApply } = renderFilter([1000, 5000])
      fireEvent.change(min, { target: { value: typed } })
      fireEvent.blur(min)
      expect(onApply).toHaveBeenLastCalledWith(minorUnits, 5000, 1000, 5000)
    }
  )

  it('names both inputs, and has no axe violations', async () => {
    currency = 'JPY'
    const { container, min, max } = renderFilter([1200, 5000])
    expect(min).toHaveAccessibleName('productCollection.filters.priceMin (JPY)')
    expect(max).toHaveAccessibleName('productCollection.filters.priceMax (JPY)')
    await expectNoAxeViolations(container)
  })
})

describe('the price filter chip', () => {
  it.each([
    ['EUR', '€12.00 — €50.00'],
    ['JPY', '¥1,200 — ¥5,000'],
    ['KWD', 'KWD 1.200 — KWD 5.000'],
  ])('shows a %s range in that currency', (code, text) => {
    currency = code
    const { result } = renderHook(() =>
      useActiveFilterChips({ currentPriceMin: 1200, currentPriceMax: 5000 })
    )
    expect(plain(result.current[0]?.label)).toBe(
      `productCollection.filters.priceRange: ${text}`
    )
  })
})
