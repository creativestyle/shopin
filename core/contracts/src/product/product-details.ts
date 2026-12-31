import { z } from 'zod'
import { ProductGalleryResponseSchema } from './product-gallery'
import { TieredPriceResponseSchema } from '../core/basic-price'
import { BadgeResponseSchema } from '../core/badge'
import { BaseEntityResponseSchema } from '../core/base-entity'
import { ConfigurableOptionResponseSchema } from './configurable-option'
import { RichTextDocumentResponseSchema } from '../content/rich-text-document'

export const ProductDetailsResponseSchema = BaseEntityResponseSchema.extend({
  variantId: z.string(),
  // Absent when the product has no price in the store currency (not sellable there).
  price: TieredPriceResponseSchema.optional(),
  gallery: ProductGalleryResponseSchema,
  /** SHOPin's neutral rich text; a product without a description has a document with no content. */
  description: RichTextDocumentResponseSchema,
  /** Attributes to read, not to choose a variant by: grouped and labelled in the active language, in display order. */
  attributeGroups: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        attributes: z.array(
          z.object({
            name: z.string(),
            label: z.string(),
            /** Text ready to show; a boolean is worded by the storefront. */
            value: z.union([z.string(), z.boolean()]),
          })
        ),
      })
    )
    .optional(),
  /** Longer content of its own, such as care instructions, each in a titled section. */
  contentSections: z
    .array(
      z.object({ title: z.string(), content: RichTextDocumentResponseSchema })
    )
    .optional(),
  seoText: z.string().optional(),
  badges: z.array(BadgeResponseSchema).optional(),
  deliveryEstimate: z.string().optional(),
  configurableOptions: z.array(ConfigurableOptionResponseSchema).optional(),
  variants: z
    .array(
      z.object({
        id: z.string(),
        /** Units left to buy, at most CART_LINE_ITEM_MAX_QUANTITY (raw stock stays hidden); absent when the platform tracks no stock for the variant (always available). */
        availableQuantity: z.number().int().nonnegative().optional(),
        attributes: z.array(
          z.object({
            name: z.string(),
            label: z.string(),
            value: z.string(),
          })
        ),
      })
    )
    .optional(),
  /**
   * Product slug per RFC 5646 locale (e.g. { 'en-US': 'red-shoes', 'de-DE': 'rote-schuhe' }).
   * Used by the language switcher to resolve the localized product URL.
   */
  slugByLocale: z.record(z.string(), z.string()).optional(),
})

export type ProductDetailsResponse = z.infer<
  typeof ProductDetailsResponseSchema
>
