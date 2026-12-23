import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Facet } from '@core/contracts/product-collection/facet'
import { Accordion } from '@/components/ui/accordion'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'
import { stubObservers } from '@/test-utils/observers'
import { ActiveFilters } from '../components/active-filters'
import { FacetAccordionItem } from '../components/facet-accordion-item'
import { FilterDropdown } from '../components/filter-dropdown'
import { PriceRangeAccordion } from '../components/price-range-accordion'

jest.unmock('next-intl')
let mockSearch = ''
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/c/shirts',
  useSearchParams: () => new URLSearchParams(mockSearch),
}))

beforeAll(stubObservers)

// As an integration labels them in German: each value's term is its key, its label the language's
const FACETS: Facet[] = [
  {
    name: 'color',
    label: 'Farbe',
    displayType: 'color',
    terms: [
      { term: 'red', label: 'Rot', count: 3, colorHex: '#ff0000' },
      { term: 'blue', label: 'Blau', count: 1, colorHex: '#0000ff' },
    ],
  },
  {
    name: 'size',
    label: 'Größe',
    displayType: 'size',
    terms: [{ term: 'size-m', label: 'M (mittel)', count: 2 }],
  },
  {
    name: 'material',
    label: 'Material',
    displayType: 'text',
    terms: [{ term: 'leather', label: 'Leder', count: 4 }],
  },
]
const [COLOR, SIZE, MATERIAL] = FACETS as [Facet, Facet, Facet]

const expanded = (facet: Facet, selected: string[] = []) => (
  <Accordion
    type='single'
    defaultValue={facet.name}
  >
    <FacetAccordionItem
      facet={facet}
      selectedValues={selected}
      onFilterToggle={jest.fn()}
    />
  </Accordion>
)

describe('facet values show their label, never their term', () => {
  it.each([
    [COLOR, 'Rot'],
    [SIZE, 'M (mittel)'],
    [MATERIAL, 'Leder (4)'],
  ])('in the drawer: $label', (facet, label) => {
    renderInLocale(expanded(facet), 'de')
    const term = facet.terms[0]!.term
    expect(screen.getByRole('region')).toHaveTextContent(label)
    expect(screen.getByRole('region')).not.toHaveTextContent(term)
  })

  it('in the drawer section of a selected value', () => {
    renderInLocale(expanded(COLOR, ['red']), 'de')
    expect(
      screen.getByRole('button', { name: /^Farbe \(1\) ?: Rot$/ })
    ).toBeInTheDocument()
  })

  it('in the toolbar dropdown', async () => {
    const user = userEvent.setup()
    renderInLocale(
      <FilterDropdown
        facet={MATERIAL}
        selectedValues={[]}
        onToggle={jest.fn()}
      />,
      'de'
    )
    screen.getByRole('button', { name: 'Material' }).focus()
    await user.keyboard('{Enter}')
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Leder (4)')
    expect(menu).not.toHaveTextContent('leather')
  })

  it('in the chip of an applied value', () => {
    mockSearch = `filters=${encodeURIComponent('{"color":["red"]}')}`
    renderInLocale(<ActiveFilters facets={FACETS} />, 'de')
    expect(
      screen.getByRole('button', { name: 'Filter Farbe: Rot entfernen' })
    ).toBeInTheDocument()
  })
})

describe('the price slider handles', () => {
  it.each([
    ['en', 'Minimum price', 'Maximum price', '€12.00', '€50.00'],
    ['de', 'Mindestpreis', 'Höchstpreis', '12,00 €', '50,00 €'],
  ] as const)(
    'are named as minimum and maximum price in %s and say their amount',
    (locale: TestLocale, minName, maxName, min, max) => {
      renderInLocale(
        <Accordion
          type='single'
          defaultValue='price'
        >
          <PriceRangeAccordion
            priceRange={{
              minPriceInCents: 1200,
              maxPriceInCents: 5000,
              currency: 'EUR',
              fractionDigits: 2,
            }}
            onPriceRangeApply={jest.fn()}
          />
        </Accordion>,
        locale
      )
      const said = (name: string) =>
        screen
          .getByRole('slider', { name })
          .getAttribute('aria-valuetext')
          ?.replace(/\s/g, ' ')
      expect(said(minName)).toBe(min)
      expect(said(maxName)).toBe(max)
      expect(
        within(screen.getByRole('region')).getAllByRole('slider')
      ).toHaveLength(2)
    }
  )
})
