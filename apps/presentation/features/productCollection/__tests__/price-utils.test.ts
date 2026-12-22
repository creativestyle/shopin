import {
  currencyFractionDigits,
  formatPriceInput,
  formatRangePrice,
  parsePriceInput,
  storeCurrency,
} from '../lib/price-utils'

// Intl separates a currency from its amount with a no-break space in some languages
const plain = (text: string) => text.replace(/\s/g, ' ')

describe('price filter amounts', () => {
  it.each([
    ['EUR', 2, 1299, '12.99'],
    ['JPY', 0, 1200, '1200'],
    ['KWD', 3, 1250, '1.250'],
  ])(
    'shows %s minor units with its %i decimal places and reads them back',
    (currency, digits, minorUnits, input) => {
      expect(currencyFractionDigits(currency)).toBe(digits)
      expect(formatPriceInput(minorUnits, currency)).toBe(input)
      expect(parsePriceInput(input, currency)).toBe(minorUnits)
    }
  )

  it.each([
    ['EUR', 'en', 1200, 5000, '€12.00', '€50.00'],
    ['EUR', 'de', 1200, 5000, '12,00 €', '50,00 €'],
    ['JPY', 'en', 1200, 5000, '¥1,200', '¥5,000'],
    ['KWD', 'en', 1250, 5000, 'KWD 1.250', 'KWD 5.000'],
  ])(
    'writes a %s range in "%s" in that currency',
    (currency, urlPrefix, min, max, from, to) => {
      expect(plain(formatRangePrice(min, currency, urlPrefix))).toBe(from)
      expect(plain(formatRangePrice(max, currency, urlPrefix))).toBe(to)
    }
  )

  it('reads an unreadable amount as 0', () => {
    expect(parsePriceInput('', 'EUR')).toBe(0)
    expect(parsePriceInput('abc', 'JPY')).toBe(0)
  })

  it("is in the store's currency", () => {
    expect(storeCurrency('en')).toBe('USD')
    expect(storeCurrency('de')).toBe('EUR')
  })
})
