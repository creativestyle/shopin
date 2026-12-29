import { localeSwitchQuery } from '../locale-switch-query'

describe('the query a language switch keeps', () => {
  it('drops a price filter, with its page, when the currency changes', () => {
    expect(
      localeSwitchQuery(
        'priceMin=1500&priceMax=5000&page=2&sort=price-asc',
        'en',
        'de'
      )
    ).toBe('sort=price-asc')
    expect(localeSwitchQuery('priceMax=5000&saleOnly=true', 'de', 'en')).toBe(
      'saleOnly=true'
    )
  })

  it('keeps a price filter when the currency stays', () => {
    expect(localeSwitchQuery('priceMin=1500&page=2', 'en', 'en')).toBe(
      'priceMin=1500&page=2'
    )
  })

  it('keeps the page and the other filters without a price filter', () => {
    expect(localeSwitchQuery('page=2&saleOnly=true', 'en', 'de')).toBe(
      'page=2&saleOnly=true'
    )
    expect(localeSwitchQuery('', 'en', 'de')).toBe('')
  })
})
