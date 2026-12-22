import {
  currencySymbol,
  formatPriceInput,
  formatRangePrice,
  parsePriceInput,
  rangeMoney,
  sliderStep,
} from '../lib/price-utils'

// Intl separates a currency from its amount with a no-break space in some languages
const plain = (text: string) => text.replace(/\s/g, ' ')

const range = (currency: string, fractionDigits: number) => ({
  minPriceInCents: 0,
  maxPriceInCents: 1,
  currency,
  fractionDigits,
})

describe('price filter amounts', () => {
  it.each([
    [2, 1299, '12.99'],
    [0, 1200, '1200'],
    [3, 1250, '1.250'],
  ])(
    'shows minor units with %i decimal places and reads them back',
    (digits, minorUnits, input) => {
      expect(formatPriceInput(minorUnits, digits)).toBe(input)
      expect(parsePriceInput(input, digits)).toBe(minorUnits)
    }
  )

  it.each([
    ['EUR', 2, 'en', 1200, 5000, '€12.00', '€50.00'],
    ['EUR', 2, 'de', 1200, 5000, '12,00 €', '50,00 €'],
    ['JPY', 0, 'en', 1200, 5000, '¥1,200', '¥5,000'],
    ['KWD', 3, 'en', 1250, 5000, 'KWD 1.250', 'KWD 5.000'],
  ])(
    'writes a %s range with %i decimal places in "%s"',
    (currency, fractionDigits, urlPrefix, min, max, from, to) => {
      const money = { currency, fractionDigits }
      expect(plain(formatRangePrice(min, money, urlPrefix))).toBe(from)
      expect(plain(formatRangePrice(max, money, urlPrefix))).toBe(to)
    }
  )

  it('takes the decimal places the range gives, not those Intl knows', () => {
    // Intl writes HUF without decimals; ISO 4217 and the platform use 2
    expect(plain(formatRangePrice(129900, range('HUF', 2), 'en'))).toBe(
      'HUF 1,299.00'
    )
    expect(parsePriceInput('1500', 2)).toBe(150000)
  })

  it('reads a decimal comma, and no amount from an empty, negative or unreadable text', () => {
    expect(parsePriceInput('12,5', 2)).toBe(1250)
    expect(parsePriceInput(' 7 ', 0)).toBe(7)
    expect(parsePriceInput('', 2)).toBeUndefined()
    expect(parsePriceInput('-3', 2)).toBeUndefined()
    expect(parsePriceInput('abc', 2)).toBeUndefined()
  })

  it("is in the range's money, else in the store's currency with its ISO 4217 decimal places", () => {
    expect(rangeMoney(range('JPY', 0), 'en')).toEqual({
      currency: 'JPY',
      fractionDigits: 0,
    })
    expect(rangeMoney(undefined, 'en')).toEqual({
      currency: 'USD',
      fractionDigits: 2,
    })
    expect(rangeMoney(undefined, 'de')).toEqual({
      currency: 'EUR',
      fractionDigits: 2,
    })
  })

  it.each([
    ['en', 'USD', '$'],
    ['de', 'EUR', '€'],
    ['en', 'JPY', '¥'],
    ['en', 'KWD', 'KWD'],
  ])(
    'writes the symbol in "%s" for %s as %s',
    (urlPrefix, currency, symbol) => {
      expect(currencySymbol(currency, urlPrefix)).toBe(symbol)
    }
  )
})

describe('the price slider step', () => {
  it.each([
    [1200, 5000, 50],
    [990, 1899000, 20000],
    [1250, 5000, 50],
    [100, 150, 1],
    [500, 500, 1],
  ])(
    'is about a hundredth of %i to %i, a round %i minor units',
    (min, max, step) => {
      expect(sliderStep(min, max)).toBe(step)
    }
  )
})
