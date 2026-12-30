import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Accordion } from '@/components/ui/accordion'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { stubObservers } from '@/test-utils/observers'
import { PriceRangeAccordion } from '../components/price-range-accordion'
import { useActiveFilterChips } from '../hooks/use-active-filter-chips'
import { ListingNavigationProvider } from '../listing-navigation'

let mockLocale = 'en'
jest.mock('next-intl', () => ({
  useTranslations:
    (ns?: string) => (key: string, values?: Record<string, unknown>) =>
      [ns ? `${ns}.${key}` : key, ...Object.values(values ?? {})].join(' '),
  useLocale: () => mockLocale,
}))
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/c/shirts',
}))

beforeAll(() => {
  stubObservers()
  // jsdom has no pointer events or pointer capture, which the slider's track press uses
  window.PointerEvent ??= class extends MouseEvent {
    pointerId: number
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 1
    }
  } as unknown as typeof PointerEvent
  Element.prototype.setPointerCapture ??= () => undefined
  Element.prototype.releasePointerCapture ??= () => undefined
  Element.prototype.hasPointerCapture ??= () => true
})
beforeEach(() => {
  mockLocale = 'en'
})

const plain = (text: string | null | undefined) => text?.replace(/\s/g, ' ')

const MONEY = {
  EUR: { currency: 'EUR', fractionDigits: 2 },
  JPY: { currency: 'JPY', fractionDigits: 0 },
  KWD: { currency: 'KWD', fractionDigits: 3 },
} as const
type Code = keyof typeof MONEY

function renderFilter(
  code: Code,
  range: [number, number],
  current: [number?, number?] = []
) {
  const onApply = jest.fn()
  const ui = (applied: [number?, number?]) => (
    <Accordion
      type='single'
      defaultValue='price'
    >
      <PriceRangeAccordion
        priceRange={{
          minPriceInCents: range[0],
          maxPriceInCents: range[1],
          ...MONEY[code],
        }}
        currentPriceMin={applied[0]}
        currentPriceMax={applied[1]}
        onPriceRangeApply={onApply}
      />
    </Accordion>
  )
  const { container, rerender } = render(ui(current))
  const input = (name: string) =>
    screen.getByLabelText(
      `productCollection.filters.${name} (${code})`
    ) as HTMLInputElement
  const thumb = (name: string) =>
    screen.getByRole('slider', { name: `productCollection.filters.${name}` })
  return {
    container,
    onApply,
    /** The URL's price filter changed, as a navigation lands */
    navigate: (applied: [number?, number?]) => rerender(ui(applied)),
    min: input('priceMin'),
    max: input('priceMax'),
    minThumb: thumb('priceMin'),
    maxThumb: thumb('priceMax'),
  }
}

describe('PriceRangeAccordion', () => {
  it.each([
    ['EUR', [1200, 5000], '12.00', '50.00', '0.01', '€12.00 — €50.00'],
    ['JPY', [1200, 5000], '1200', '5000', '1', '¥1,200 — ¥5,000'],
    ['KWD', [1250, 5000], '1.250', '5.000', '0.001', 'KWD 1.250 — KWD 5.000'],
  ] as const)(
    'shows a %s range in that currency, in the inputs and the heading',
    (code, range, min, max, step, heading) => {
      const filter = renderFilter(code, [...range], [...range])
      expect(filter.min.value).toBe(min)
      expect(filter.max.value).toBe(max)
      expect(filter.min.step).toBe(step)
      expect(filter.max.step).toBe(step)
      expect(plain(screen.getByRole('button').textContent)).toContain(heading)
    }
  )

  it('shows a EUR range as German writes it', () => {
    mockLocale = 'de'
    renderFilter('EUR', [1200, 5000], [1200, 5000])
    expect(plain(screen.getByRole('button').textContent)).toContain(
      '12,00 € — 50,00 €'
    )
    expect(
      screen.getAllByText('€', { selector: '[aria-hidden]' })
    ).toHaveLength(2)
  })

  it.each([
    ['EUR', [1200, 5000], 'min', '20', [2000, 5000]],
    ['EUR', [1200, 5000], 'max', '30', [1200, 3000]],
    ['EUR', [1200, 5000], 'min', '12.5', [1250, 5000]],
    ['JPY', [1200, 5000], 'min', '2000', [2000, 5000]],
    ['KWD', [1250, 5000], 'max', '2.125', [1250, 2125]],
  ] as const)(
    'reads a %s amount typed digit by digit into %s once it leaves the input',
    async (code, range, bound, typed, applied) => {
      const user = userEvent.setup()
      const filter = renderFilter(code, [...range])
      const input = filter[bound]
      await user.clear(input)
      await user.type(input, typed)
      expect(input.value).toBe(typed)
      expect(filter.onApply).not.toHaveBeenCalled()
      await user.tab()
      expect(filter.onApply).toHaveBeenCalledTimes(1)
      expect(filter.onApply).toHaveBeenCalledWith(...applied, ...range)
    }
  )

  it('applies a typed amount on Enter, and not again when the input loses focus', async () => {
    const user = userEvent.setup()
    const { max, onApply } = renderFilter('EUR', [1200, 5000])
    await user.clear(max)
    await user.type(max, '30{Enter}')
    await user.tab()
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith(1200, 3000, 1200, 5000)
  })

  it('keeps a typed amount within the range and the other bound', async () => {
    const user = userEvent.setup()
    const { min, max, onApply } = renderFilter(
      'EUR',
      [1200, 5000],
      [2000, 3000]
    )
    await user.clear(min)
    await user.type(min, '40')
    await user.tab()
    expect(onApply).toHaveBeenLastCalledWith(3000, 3000, 1200, 5000)
    await user.clear(max)
    await user.type(max, '99')
    await user.tab()
    expect(onApply).toHaveBeenLastCalledWith(3000, 5000, 1200, 5000)
  })

  it('applies nothing for an emptied input, and shows its amount again', () => {
    // fireEvent: user-event rewrites a value set on a number input it focused to String(Number(v)), "12.00" to "12"
    const { min, onApply } = renderFilter('EUR', [1200, 5000])
    fireEvent.change(min, { target: { value: '' } })
    fireEvent.blur(min)
    expect(onApply).not.toHaveBeenCalled()
    expect(min.value).toBe('12.00')
  })

  it.each([
    ['EUR', [1200, 5000], 50, '€12.50'],
    ['JPY', [1200, 5000], 50, '¥1,250'],
    ['KWD', [1250, 5000], 50, 'KWD 1.300'],
  ] as const)(
    'moves a %s thumb a hundredth of the range per arrow key and says its amount',
    (code, range, step, said) => {
      const { minThumb, maxThumb, onApply } = renderFilter(code, [...range])
      expect(plain(minThumb.getAttribute('aria-valuetext'))).toBe(
        plain(
          new Intl.NumberFormat('en', {
            style: 'currency',
            currency: code,
            minimumFractionDigits: MONEY[code].fractionDigits,
          }).format(range[0] / 10 ** MONEY[code].fractionDigits)
        )
      )
      fireEvent.keyDown(minThumb, { key: 'ArrowRight' })
      expect(minThumb).toHaveAttribute('aria-valuenow', String(range[0] + step))
      expect(plain(minThumb.getAttribute('aria-valuetext'))).toBe(said)
      expect(onApply).toHaveBeenLastCalledWith(
        range[0] + step,
        range[1],
        ...range
      )
      expect(maxThumb).toHaveAttribute('aria-valuenow', String(range[1]))
    }
  )

  it('keeps what is typed in one input while the other bound it applied lands', () => {
    const { min, max, onApply, navigate } = renderFilter('EUR', [1200, 5000])
    fireEvent.change(min, { target: { value: '20' } })
    fireEvent.blur(min)
    fireEvent.change(max, { target: { value: '45' } })
    navigate([2000, undefined])
    expect(max.value).toBe('45')
    fireEvent.keyDown(max, { key: 'Enter' })
    expect(onApply).toHaveBeenLastCalledWith(2000, 4500, 1200, 5000)
  })

  it('reaches both ends of a range that is no whole number of slider steps with Home and End', () => {
    const range = [891, 1709100] as const
    const { minThumb, maxThumb, onApply } = renderFilter(
      'EUR',
      [...range],
      [200891, 1000000]
    )
    fireEvent.keyDown(maxThumb, { key: 'End' })
    expect(onApply).toHaveBeenLastCalledWith(200891, 1709100, ...range)
    expect(maxThumb).toHaveAttribute('aria-valuenow', '1709100')
    fireEvent.keyDown(minThumb, { key: 'Home' })
    expect(onApply).toHaveBeenLastCalledWith(891, 1709100, ...range)
    expect(minThumb).toHaveAttribute('aria-valuenow', '891')
    const calls = onApply.mock.calls.length
    fireEvent.keyDown(maxThumb, { key: 'End' })
    expect(onApply).toHaveBeenCalledTimes(calls)
  })

  it('keeps a bound typed and committed by a press on the slider track', () => {
    const { min, onApply, container } = renderFilter('EUR', [1200, 5000])
    act(() => min.focus())
    fireEvent.change(min, { target: { value: '20' } })
    const track = container.querySelector('[data-slot="slider"]') as HTMLElement
    track.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 100,
        height: 10,
        right: 100,
        bottom: 10,
        x: 0,
        y: 0,
      }) as DOMRect
    // Near the right end: the max thumb moves, and the press takes focus from the input
    fireEvent.pointerDown(track, { clientX: 90, pointerId: 1 })
    fireEvent.pointerUp(track, { clientX: 90, pointerId: 1 })
    expect(onApply).toHaveBeenNthCalledWith(1, 2000, 5000, 1200, 5000)
    expect(onApply).toHaveBeenLastCalledWith(2000, 4600, 1200, 5000)
    expect(Number(min.value)).toBe(20)
  })

  it('names the inputs and the slider thumbs, and has no axe violations', async () => {
    const { container, min, max } = renderFilter('JPY', [1200, 5000])
    expect(min).toHaveAccessibleName('productCollection.filters.priceMin (JPY)')
    expect(max).toHaveAccessibleName('productCollection.filters.priceMax (JPY)')
    await expectNoAxeViolations(container)
  })
})

describe('the price filter chip', () => {
  const chip = (priceRange?: { currency: string; fractionDigits: number }) =>
    plain(
      renderHook(
        () =>
          useActiveFilterChips({
            currentPriceMin: 1200,
            currentPriceMax: 5000,
            priceRange: priceRange && {
              minPriceInCents: 0,
              maxPriceInCents: 9000,
              ...priceRange,
            },
          }),
        { wrapper: ListingNavigationProvider }
      ).result.current[0]?.label
    )

  it.each([
    ['EUR', '€12.00 — €50.00'],
    ['JPY', '¥1,200 — ¥5,000'],
    ['KWD', 'KWD 1.200 — KWD 5.000'],
  ] as const)("shows a %s range in the range's money", (code, text) => {
    expect(chip(MONEY[code])).toBe(
      `productCollection.filters.priceRange: ${text}`
    )
  })

  it("shows the store's currency while the listing has no price range", () => {
    expect(chip()).toBe('productCollection.filters.priceRange: $12.00 — $50.00')
    mockLocale = 'de'
    expect(chip()).toBe(
      'productCollection.filters.priceRange: 12,00 € — 50,00 €'
    )
  })
})
