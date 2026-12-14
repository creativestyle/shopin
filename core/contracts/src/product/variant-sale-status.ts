import { z } from 'zod'

/** A variant as an order line names it: by its id, else its sku, else the product's master variant. */
export const VariantReferenceSchema = z.object({
  productId: z.string(),
  variantId: z.string().optional(),
  sku: z.string().optional(),
})

export type VariantReference = z.infer<typeof VariantReferenceSchema>

/** Whether a variant can still be bought, and its stock; no `availableQuantity` when the platform tracks none. */
export const VariantSaleStatusSchema = z.object({
  sold: z.boolean(),
  availableQuantity: z.number().int().nonnegative().optional(),
})

export type VariantSaleStatus = z.infer<typeof VariantSaleStatusSchema>
