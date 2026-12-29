import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Facet } from '@core/contracts/product-collection/facet'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale } from '@/test-utils/intl'
import { stubObservers } from '@/test-utils/observers'
import { ColorFilterOptions } from '../components/color-filter-options'
import { FilterDropdown } from '../components/filter-dropdown'
import { SizeFilterOptions } from '../components/size-filter-options'

jest.unmock('next-intl')

beforeAll(() => {
  stubObservers()
})

const SIZES: Facet = {
  name: 'size',
  label: 'Size',
  displayType: 'size',
  terms: [
    { term: 'S', label: 'S', count: 3 },
    { term: 'M', label: 'M', count: 2 },
  ],
}

const MATERIALS: Facet = {
  name: 'material',
  label: 'Material',
  displayType: 'text',
  terms: [
    { term: 'cotton', label: 'Cotton', count: 3 },
    { term: 'wool', label: 'Wool', count: 1 },
  ],
}

const COLORS: Facet = {
  name: 'color',
  label: 'Color',
  displayType: 'color',
  terms: [
    { term: 'red', label: 'Red', count: 1, colorHex: '#ff0000' },
    { term: 'blue', label: 'Blue', count: 4, colorHex: '#0000ff' },
  ],
}

describe('filter options say which ones are selected', () => {
  it('the drawer presses the selected size only', () => {
    renderInLocale(
      <SizeFilterOptions
        terms={SIZES.terms}
        selectedValues={['M']}
        facetName={SIZES.name}
        onToggle={jest.fn()}
      />,
      'en'
    )

    expect(
      screen.getByRole('button', { name: 'M', pressed: true })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'S', pressed: false })
    ).toBeInTheDocument()
  })

  it('the drawer presses the selected colour only', () => {
    renderInLocale(
      <ColorFilterOptions
        terms={COLORS.terms}
        selectedValues={['blue']}
        facetName={COLORS.name}
        onToggle={jest.fn()}
      />,
      'en'
    )

    expect(
      screen.getByRole('button', { name: 'Blue', pressed: true })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Red', pressed: false })
    ).toBeInTheDocument()
  })

  it.each([SIZES, COLORS])(
    'the $label dropdown checks the selected option only',
    async (facet) => {
      const user = userEvent.setup()
      const [other, selected] = facet.terms
      renderInLocale(
        <FilterDropdown
          facet={facet}
          selectedValues={[selected.term]}
          onToggle={jest.fn()}
        />,
        'en'
      )

      screen.getByRole('button', { name: facet.label }).focus()
      await user.keyboard('{Enter}')

      expect(
        await screen.findByRole('menuitemcheckbox', {
          name: selected.label,
          checked: true,
        })
      ).toBeInTheDocument()
      expect(
        screen.getByRole('menuitemcheckbox', {
          name: other.label,
          checked: false,
        })
      ).toBeInTheDocument()
    }
  )

  it('a text facet dropdown checks the selected option only, each option one named checkbox', async () => {
    const user = userEvent.setup()
    renderInLocale(
      <FilterDropdown
        facet={MATERIALS}
        selectedValues={['wool']}
        onToggle={jest.fn()}
      />,
      'en'
    )

    screen.getByRole('button', { name: MATERIALS.label }).focus()
    await user.keyboard('{Enter}')

    expect(
      await screen.findByRole('menuitemcheckbox', {
        name: 'Wool (1)',
        checked: true,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitemcheckbox', {
        name: 'Cotton (3)',
        checked: false,
      })
    ).toBeInTheDocument()
    await expectNoAxeViolations(screen.getByRole('menu'))
  })

  it('an open dropdown leaves the rest of the page to screen readers', async () => {
    const user = userEvent.setup()
    renderInLocale(
      <>
        <button type='button'>Sort by</button>
        <FilterDropdown
          facet={SIZES}
          selectedValues={[]}
          onToggle={jest.fn()}
        />
      </>,
      'en'
    )

    screen.getByRole('button', { name: SIZES.label }).focus()
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('menu')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort by' })).toBeInTheDocument()
  })

  it('choosing an option in the dropdown keeps it open', async () => {
    const user = userEvent.setup()
    const onToggle = jest.fn()
    renderInLocale(
      <FilterDropdown
        facet={SIZES}
        selectedValues={[]}
        onToggle={onToggle}
      />,
      'en'
    )

    screen.getByRole('button', { name: SIZES.label }).focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'M' }))

    expect(onToggle).toHaveBeenCalledWith(SIZES.name, 'M')
    expect(screen.getByRole('menu')).toBeInTheDocument()
  })
})
