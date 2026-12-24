import { useState } from 'react'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderInLocale } from '@/test-utils/intl'
import { ResultCountStatus } from '../result-count-status'

jest.unmock('next-intl')

const status = (total: number, resultsKey: string) => (
  <ResultCountStatus
    total={total}
    resultsKey={resultsKey}
  />
)

const later = () =>
  act(async () => {
    jest.advanceTimersByTime(300)
  })

describe('the search page result count', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('mounts empty and polite, then says the count: a region mounted with its text is not announced', async () => {
    renderInLocale(status(24, 'shirt'), 'en')
    const region = screen.getByRole('status')

    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toBeEmptyDOMElement()
    await later()
    expect(region).toHaveTextContent('24 products found')
  })

  it('says the count in the active language', async () => {
    renderInLocale(status(1, 'hemd'), 'de')
    await later()

    expect(screen.getByRole('status')).toHaveTextContent('1 Produkt gefunden')
  })

  it('says an unchanged count again for a new answer, in the same region', async () => {
    function Refined() {
      const [key, setKey] = useState('shirt')
      return (
        <>
          <button
            type='button'
            onClick={() => setKey('shirt+saleOnly')}
          >
            refine
          </button>
          {status(24, key)}
        </>
      )
    }
    renderInLocale(<Refined />, 'en')
    await later()
    const region = screen.getByRole('status')
    const said = region.firstChild

    fireEvent.click(screen.getByRole('button', { name: 'refine' }))
    await later()

    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent('24 products found')
    expect(region.firstChild).not.toBe(said)
  })
})
