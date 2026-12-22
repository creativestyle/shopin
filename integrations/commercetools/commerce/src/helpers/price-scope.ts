import type { _SearchQuery } from '@commercetools/platform-sdk'
import type { PriceSelection } from '../config/stores'

const PRICES = 'variants.prices'

const exact = (field: string, value: string): _SearchQuery => ({
  exact: { field: `${PRICES}.${field}`, value },
})

const unset = (field: string): _SearchQuery => ({
  not: [{ exists: { field: `${PRICES}.${field}` } }],
})

/** Conditions on one embedded price: those the cards' price selection can pick (commercetools matches them on the same price) */
export function priceScope({
  priceCurrency,
  priceCountry,
  priceChannel,
}: PriceSelection): _SearchQuery[] {
  return [
    exact('currencyCode', priceCurrency),
    { or: [exact('country', priceCountry), unset('country')] },
    priceChannel
      ? { or: [exact('channel', priceChannel), unset('channel')] }
      : unset('channel'),
    unset('customerGroup'),
  ]
}

/** Products with a discounted price in the scope */
export function onSaleIn(prices: PriceSelection): _SearchQuery {
  return {
    and: [...priceScope(prices), { exists: { field: `${PRICES}.discounted` } }],
  }
}
