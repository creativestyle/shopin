import type { MockApi } from '../client/client.module'
import type { BadgeResponse } from '@core/contracts/core/badge'
import type { BasicPriceResponse } from '@core/contracts/core/basic-price'

type Faker = ReturnType<MockApi['getFaker']>

/** The red "-NN%" badge of a discounted price */
export function discountBadge(
  price: BasicPriceResponse
): BadgeResponse | undefined {
  if (
    price.discountedPriceInCents === undefined ||
    price.regularPriceInCents <= 0
  ) {
    return undefined
  }
  const pct = Math.round(
    (1 - price.discountedPriceInCents / price.regularPriceInCents) * 100
  )
  return { variant: 'red', text: `-${pct}%` }
}

export function createShopinBadges(
  faker: Faker,
  price: BasicPriceResponse
): BadgeResponse[] | undefined {
  const discount = discountBadge(price)
  if (discount) {
    const maybeNew =
      faker.helpers.maybe(() => ({ variant: 'blue' as const, text: 'NEW' }), {
        probability: 0.5,
      }) || undefined
    return [discount, maybeNew].filter(Boolean) as BadgeResponse[]
  }

  return faker.helpers.maybe(
    () => [{ variant: 'blue' as const, text: 'NEW' }],
    { probability: 0.4 }
  )
}
