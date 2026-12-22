import type { _SearchQuery } from '@commercetools/platform-sdk'
import type { PriceSelection } from '../config/stores'

const PRICES = 'variants.prices'

/** A price's amount as its card shows it: the discounted one when a product discount applies */
export const SHOWN_AMOUNT = `${PRICES}.currentCentAmount`

const exact = (field: string, value: string | boolean): _SearchQuery => ({
  exact: { field: `${PRICES}.${field}`, value },
})

const unset = (field: string): _SearchQuery => ({
  not: [{ exists: { field: `${PRICES}.${field}` } }],
})

/** Conditions on one price the cards' price selection may pick; a variant with several such prices matches on any of them */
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
  return { and: [...priceScope(prices), exact('discounted', true)] }
}
