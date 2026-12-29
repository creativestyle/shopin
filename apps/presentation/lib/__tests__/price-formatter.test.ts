import { formatPrice, formatPriceWithPrefix } from '../price-formatter'

// Intl separates currency and amount with a no-break space
const normalize = (value: string) => value.replace(/\s/g, ' ')

describe('formatPrice', () => {
  it('shows a currency without minor units at its whole amount', () => {
    expect(
      formatPrice(1200, 'en-US', { currency: 'JPY', fractionDigits: 0 })
    ).toBe('¥1,200')
  })

  it('shows a three-digit currency with three decimals of the same amount', () => {
    expect(
      normalize(
        formatPrice(1234, 'en-US', { currency: 'KWD', fractionDigits: 3 })
      )
    ).toBe('KWD 1.234')
  })

  it('keeps a two-digit currency in cents', () => {
    expect(
      formatPrice(1250, 'en-US', { currency: 'EUR', fractionDigits: 2 })
    ).toBe('€12.50')
  })

  it("uses the currency's own digits when none are given", () => {
    expect(formatPrice(1200, 'en-US', { currency: 'JPY' })).toBe('¥1,200')
  })
  it("reads an amount without digits in the currency's ISO 4217 minor units, not Intl's display digits", () => {
    expect(normalize(formatPrice(50000, 'en-US', { currency: 'HUF' }))).toBe(
      'HUF 500'
    )
  })

  it("writes an amount in the URL prefix's language", () => {
    expect(
      normalize(
        formatPriceWithPrefix(1200, 'de', {
          currency: 'EUR',
          fractionDigits: 2,
        })
      )
    ).toBe('12,00 €')
  })

  it('shows the decimal places it is given, not those Intl knows', () => {
    expect(
      normalize(
        formatPriceWithPrefix(129900, 'en', {
          currency: 'HUF',
          fractionDigits: 2,
        })
      )
    ).toBe('HUF 1,299.00')
  })
})
