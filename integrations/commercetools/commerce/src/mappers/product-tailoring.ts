import type { ProductProjectionApiResponse } from '../schemas/product-projection'
import type { ProductVariantApiResponse } from '../schemas/product-variant'
import type { LocalizedStringApiResponse } from '../schemas/localized-string'
import type { ProductTailoringDataApiResponse } from '../schemas/product-tailoring'

/** The original values, with each language the tailoring sets (non-empty) taken over. */
export function mergeLocalized<
  T extends LocalizedStringApiResponse | undefined,
>(original: T, tailored: LocalizedStringApiResponse | undefined): T {
  const set = Object.entries(tailored ?? {}).filter(
    ([, value]) => value.trim() !== ''
  )
  return set.length === 0
    ? original
    : ({ ...original, ...Object.fromEntries(set) } as T)
}

/** The variant with its tailored images (matched by id, else sku), when the tailoring sets any. */
function tailorVariant(
  variant: ProductVariantApiResponse,
  tailoring: ProductTailoringDataApiResponse
): ProductVariantApiResponse {
  const images = tailoring.variants?.find((tailored) =>
    tailored.id !== undefined
      ? tailored.id === variant.id
      : tailored.sku !== undefined && tailored.sku === variant.sku
  )?.images
  return images?.length ? { ...variant, images } : variant
}

/** The projection with the store's published tailoring over it, field by field; prices, attributes and categories stay. */
export function applyTailoring(
  product: ProductProjectionApiResponse,
  tailoring: ProductTailoringDataApiResponse | undefined
): ProductProjectionApiResponse {
  if (!tailoring) {
    return product
  }
  return {
    ...product,
    name: mergeLocalized(product.name, tailoring.name),
    slug: mergeLocalized(product.slug, tailoring.slug),
    description: mergeLocalized(product.description, tailoring.description),
    metaTitle: mergeLocalized(product.metaTitle, tailoring.metaTitle),
    metaDescription: mergeLocalized(
      product.metaDescription,
      tailoring.metaDescription
    ),
    masterVariant: tailorVariant(product.masterVariant, tailoring),
    ...(product.variants && {
      variants: product.variants.map((v) => tailorVariant(v, tailoring)),
    }),
  }
}
