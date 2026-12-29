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

/** A quantity price: what each unit costs once a cart line holds `minimumQuantity` of them. */
export const PriceTierSchema = z.object({
  minimumQuantity: z.number().int().min(2),
  unitPriceInCents: z.number(),
})

export type PriceTier = z.infer<typeof PriceTierSchema>

/** A price with its quantity tiers by ascending minimum quantity; absent when none applies. */
export const TieredPriceResponseSchema = BasicPriceResponseSchema.extend({
  tiers: z.array(PriceTierSchema).optional(),
})

/** The tiers a shopper can get, by ascending minimum quantity: none under a product discount, which replaces them. */
export const applicableTiers = (
  tiers: PriceTier[] = [],
  hasProductDiscount: boolean
): PriceTier[] =>
  hasProductDiscount
    ? []
    : [...tiers].sort((a, b) => a.minimumQuantity - b.minimumQuantity)

/** The tier all `quantity` units of a line are priced at, from ascending tiers; undefined below the first minimum. */
export const tierFor = (
  tiers: PriceTier[],
  quantity: number
): PriceTier | undefined =>
  tiers.findLast(({ minimumQuantity }) => minimumQuantity <= quantity)

/** Whether two prices ask for the same money: the amount to pay (minor units) and the currency. */
export const isSameAmount = (a: BasicPriceResponse, b: BasicPriceResponse) =>
  (a.discountedPriceInCents ?? a.regularPriceInCents) ===
    (b.discountedPriceInCents ?? b.regularPriceInCents) &&
  a.currency === b.currency
