import { z } from 'zod'
import { ProductCardResponseSchema } from './product-card'
import { PageResponseSchema } from '../page/page'
import { FacetsResponseSchema } from './facet'
import { PriceRangeSchema, CategoryTreeNodeSchema } from './product-collection'
import {
  ITEMS_PER_PAGE,
  MIN_PAGE,
  MIN_ITEMS_PER_PAGE,
  MAX_ITEMS_PER_PAGE,
  OPTIONAL_SORT_OPTIONS,
  SORT_OPTIONS_BY_LISTING,
  defaultSort,
  type Listing,
  type ListingSortOption,
  type OptionalSortOption,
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
  /** The sorts the listing offers, in menu order; without them, those of offeredSorts('category') */
  sorts: z.array(z.enum(SORT_OPTIONS_BY_LISTING.category)).optional(),
})

export type ProductCollectionPageResponse = z.infer<
  typeof ProductCollectionPageResponseSchema
>

export const ProductCollectionSlugSchema = z
  .string()
  .min(1, 'Product collection slug is required')
  .max(255, 'Product collection slug is too long')

// Reusable schemas for pagination parameters
export const PageSchema = z.coerce
  .number()
  .int()
  .min(MIN_PAGE)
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

const OPTIONAL_SORTS: readonly string[] = Object.values(OPTIONAL_SORT_OPTIONS)

type ListingSorts<L extends Listing> =
  (typeof SORT_OPTIONS_BY_LISTING)[L][number]

/** The sorts a listing offers, in menu order: every one it can offer, but the optional ones not in `optional` */
export const offeredSorts = <L extends Listing>(
  listing: L,
  optional: readonly OptionalSortOption[] = []
): ListingSorts<L>[] =>
  (SORT_OPTIONS_BY_LISTING[listing] as readonly ListingSorts<L>[]).filter(
    (sort) =>
      !OPTIONAL_SORTS.includes(sort) ||
      (optional as readonly string[]).includes(sort)
  )

/** `sort` when it is one of the `offered`, else the listing's default */
export const offeredSort = (
  listing: Listing,
  offered: readonly ListingSortOption[],
  sort: ListingSortOption
): ListingSortOption => (offered.includes(sort) ? sort : defaultSort(listing))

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

// Schema for saleOnly parameter - parses 'true'/'false' string or accepts boolean
export const SaleOnlySchema = z
  .union([z.boolean(), z.string().transform((val) => val === 'true')])
  .optional()
  .default(false)

// Schema for price range parameters (in cents)
export const PriceMinSchema = z.coerce.number().int().min(0).optional()

export const PriceMaxSchema = z.coerce.number().int().min(0).optional()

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
