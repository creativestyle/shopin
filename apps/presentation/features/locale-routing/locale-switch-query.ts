import {
  getLocale,
  urlPrefixToRfc,
  SEARCH_PARAM_PAGE,
  SEARCH_PARAM_PRICE_MAX,
  SEARCH_PARAM_PRICE_MIN,
} from '@config/constants'

const currencyOf = (urlPrefix: string) =>
  getLocale(urlPrefixToRfc(urlPrefix)).currency

/** The query a switch to `toPrefix` keeps: a price filter, in the old currency's minor units, goes with its page when the currency changes */
export function localeSwitchQuery(
  query: string,
  fromPrefix: string,
  toPrefix: string
): string {
  const params = new URLSearchParams(query)
  const priceFiltered =
    params.has(SEARCH_PARAM_PRICE_MIN) || params.has(SEARCH_PARAM_PRICE_MAX)
  if (priceFiltered && currencyOf(fromPrefix) !== currencyOf(toPrefix)) {
    params.delete(SEARCH_PARAM_PRICE_MIN)
    params.delete(SEARCH_PARAM_PRICE_MAX)
    params.delete(SEARCH_PARAM_PAGE)
  }
  return params.toString()
}
