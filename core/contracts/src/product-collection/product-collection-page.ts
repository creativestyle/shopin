import { z } from 'zod'
import { ProductCardResponseSchema } from './product-card'
import { PageResponseSchema } from '../page/page'
import { FacetsResponseSchema } from './facet'
import { PriceRangeSchema, CategoryTreeNodeSchema } from './product-collection'
import { SLUG_FORMAT } from '../core/path-params'
import {
  ITEMS_PER_PAGE,
  MIN_PAGE,
  MAX_PAGE,
  MAX_PRICE_IN_CENTS,
  MIN_ITEMS_PER_PAGE,
  MAX_ITEMS_PER_PAGE,
  SORT_OPTIONS_BY_LISTING,
  defaultSort,
  type Listing,
} from '@config/constants'

export const ProductCollectionPageResponseSchema = PageResponseSchema.extend({
  productList: z.array(ProductCardResponseSchema),
  total: z.number().int().min(0),
  facets: FacetsResponseSchema.optional(),
  priceRange: PriceRangeSchema.optional(),
  categoryTree: z.array(CategoryTreeNodeSchema).optional(),
  currentCategoryId: z.string().optional(),
  categoryName: z.string().optional(),
  slugByLocale: z.record(z.string(), z.string()).optional(),
})

export type ProductCollectionPageResponse = z.infer<
  typeof ProductCollectionPageResponseSchema
>

export const ProductCollectionSlugSchema = z
  .string()
  .min(1, 'Product collection slug is required')
  .max(255, 'Product collection slug is too long')
  .regex(SLUG_FORMAT)

// Reusable schemas for pagination parameters
export const PageSchema = z.coerce
  .number()
  .int()
  .min(MIN_PAGE)
  .max(MAX_PAGE)
  .optional()
  .default(MIN_PAGE)
export const LimitSchema = z.coerce
  .number()
  .int()
  .min(MIN_ITEMS_PER_PAGE)
  .max(MAX_ITEMS_PER_PAGE)
  .optional()
  .default(ITEMS_PER_PAGE)

// Schema for a listing's sort parameter: a missing, unknown, repeated or not offered value falls back to its default
export const sortSchema = (listing: Listing) =>
  z.enum(SORT_OPTIONS_BY_LISTING[listing]).catch(defaultSort(listing))

// Base filters schema - Record of attribute name to array of selected values
const FiltersRecordSchema = z.record(z.string(), z.array(z.string()))

// Schema for filters parameter - parses JSON string or accepts object directly
export const FiltersSchema = z
  .union([
    // Accept direct object (for programmatic use)
    FiltersRecordSchema,
    // Accept JSON string (for URL query parameter)
    z.string().transform((val, ctx) => {
      if (!val) {
        return undefined
      }
      try {
        const parsed = JSON.parse(val)
        return FiltersRecordSchema.parse(parsed)
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid JSON format for filters',
        })
        return z.NEVER
      }
    }),
  ])
  .optional()

export type Filters = z.infer<typeof FiltersRecordSchema> | undefined

// Schema for saleOnly parameter - a boolean or 'true'/'false'; any other value is refused
export const SaleOnlySchema = z
  .union([
    z.boolean(),
    z.enum(['true', 'false']).transform((val) => val === 'true'),
  ])
  .optional()
  .default(false)

// Schema for price range parameters (in cents); an empty value is refused, not read as 0
export const PriceMinSchema = z
  .string()
  .trim()
  .min(1)
  .pipe(z.coerce.number<string>().int().min(0).max(MAX_PRICE_IN_CENTS))
  .optional()

export const PriceMaxSchema = PriceMinSchema

export const ProductCollectionPageRequestSchema = z.object({
  productCollectionSlug: ProductCollectionSlugSchema,
  page: PageSchema,
  limit: LimitSchema,
  sort: sortSchema('category'),
  filters: FiltersSchema,
  saleOnly: SaleOnlySchema,
  priceMin: PriceMinSchema,
  priceMax: PriceMaxSchema,
})

export type ProductCollectionPageRequest = z.infer<
  typeof ProductCollectionPageRequestSchema
>
