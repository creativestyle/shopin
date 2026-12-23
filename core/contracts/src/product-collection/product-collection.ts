import { z } from 'zod'
import { ProductCardResponseSchema } from './product-card'
import { CrumbResponseSchema } from '../core/crumb'
import { FacetsResponseSchema } from './facet'
import { PageSeoSchema } from '../page/page'

export const PriceRangeSchema = z.object({
  minPriceInCents: z.number().int().min(0),
  maxPriceInCents: z.number().int().min(0),
  /** ISO 4217 code of the amounts; without it, the store's currency */
  currency: z.string().optional(),
  /** Decimal places of the amounts, which are in units of 10^-fractionDigits; without them, the currency's ISO 4217 ones */
  fractionDigits: z.number().int().min(0).optional(),
})

export type PriceRange = z.infer<typeof PriceRangeSchema>

export const CategoryTreeNodeSchema: z.ZodType<{
  id: string
  name: string
  slug: string
  children?: CategoryTreeNode[]
}> = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  children: z.lazy(() => z.array(CategoryTreeNodeSchema)).optional(),
})

export type CategoryTreeNode = z.infer<typeof CategoryTreeNodeSchema>

export const ProductCollectionResponseSchema = z.object({
  productList: z.array(ProductCardResponseSchema),
  breadcrumb: z.array(CrumbResponseSchema),
  total: z.number().int().min(0),
  facets: FacetsResponseSchema.optional(),
  priceRange: PriceRangeSchema.optional(),
  categoryTree: z.array(CategoryTreeNodeSchema).optional(),
  currentCategoryId: z.string().optional(),
  categoryName: z.string().optional(),
  /**
   * Category slug per RFC 5646 locale (e.g. { 'en-US': 'shoes', 'de-DE': 'schuhe' }).
   * Used by the language switcher to resolve the localized category URL.
   */
  slugByLocale: z.record(z.string(), z.string()).optional(),
  seo: PageSeoSchema.optional(),
  /** Whether the listing can be sorted by `best-selling` now; an integration that counts no sales leaves it out */
  bestSelling: z.boolean().optional(),
})

export type ProductCollectionResponse = z.infer<
  typeof ProductCollectionResponseSchema
>
