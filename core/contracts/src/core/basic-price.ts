import { z } from 'zod'

export const BasicPriceResponseSchema = z.object({
  regularPriceInCents: z.number(),
  discountedPriceInCents: z.number().optional(),
  currency: z.string(),
  fractionDigits: z.number().optional(),
  recommendedRetailPriceInCents: z.number().optional(),
  omnibusPriceInCents: z.number().optional(),
})

export type BasicPriceResponse = z.infer<typeof BasicPriceResponseSchema>

/** Whether two prices ask for the same money: the amount to pay (minor units) and the currency. */
export const isSameAmount = (a: BasicPriceResponse, b: BasicPriceResponse) =>
  (a.discountedPriceInCents ?? a.regularPriceInCents) ===
    (b.discountedPriceInCents ?? b.regularPriceInCents) &&
  a.currency === b.currency
