import type {
  ShoppingList,
  ShoppingListLineItem,
} from '@commercetools/platform-sdk'
import type { WishlistResponse } from '@core/contracts/wishlist/wishlist'
import { WishlistResponseSchema } from '@core/contracts/wishlist/wishlist'
import { getLocalizedString as mapLocalized } from '../helpers/get-localized-string'
import { fetchProjectionsByIds } from '../helpers/fetch-projections'
import {
  createBasicPrice,
  moneyFractionDigits,
} from '../helpers/create-basic-price'
import type { ProductProjectionApiResponse } from '../schemas/product-projection'
import type { PriceSelection } from '../config/stores'
import type { ByProjectKeyRequestBuilder } from '@commercetools/platform-sdk'

type ValidLineItem = Omit<ShoppingListLineItem, 'productId' | 'variant'> & {
  productId: string
  variant: NonNullable<ShoppingListLineItem['variant']>
}

/**
 * Maps a Commercetools ShoppingList to WishlistResponse
 * Fetches product projections to get slugs, prices and the store's tailoring for the current language
 */
export async function mapShoppingListToWishlist(
  shoppingList: ShoppingList,
  currentLanguage: string,
  client: ByProjectKeyRequestBuilder,
  prices: PriceSelection,
  storeKey: string
): Promise<WishlistResponse & { version: number }> {
  // Drop items whose product was deleted/unpublished (no variant). Items without a price in
  // the store currency stay on the list and show no price.
  const lineItems = (shoppingList.lineItems ?? []).filter(
    (item): item is ValidLineItem => !!item.productId && !!item.variant
  )

  // Shopping list expansion returns neither slugs nor a selected price, so fetch the
  // product projections with Price Selection: the wishlist then shows the same price
  // as the product page, the one commercetools picked for this store.
  const productIds = [...new Set(lineItems.map((item) => item.productId))]
  const projections = await fetchProjectionsByIds(
    client,
    productIds,
    currentLanguage,
    prices,
    storeKey,
    lineItems.map((item) => item.variant.id)
  )
  const projectionById = new Map<string, ProductProjectionApiResponse>(
    projections.map((product) => [product.id, product])
  )

  const items = lineItems.map((lineItem) => {
    const projection = projectionById.get(lineItem.productId)
    // The projection carries the store's tailored name and images
    const productName =
      (projection && mapLocalized(projection.name, currentLanguage)) ||
      (mapLocalized(lineItem.name, currentLanguage) ?? '')
    const variant = projection
      ? [projection.masterVariant, ...(projection.variants ?? [])].find(
          (v) => v.id === lineItem.variant.id
        )
      : undefined
    const variantPrice = variant?.price
    const price =
      variantPrice &&
      createBasicPrice(variantPrice.value.centAmount, {
        currency: variantPrice.value.currencyCode,
        discountedPriceInCents: variantPrice.discounted?.value.centAmount,
        fractionDigits: moneyFractionDigits(variantPrice.value),
      })

    return {
      id: lineItem.id,
      product: {
        id: lineItem.productId,
        name: productName,
        slug: projection
          ? mapLocalized(projection.slug, currentLanguage) || projection.id
          : '',
        image: {
          src:
            variant?.images?.[0]?.url ??
            lineItem.variant.images?.[0]?.url ??
            '/placeholder-product.png',
          alt: productName,
        },
        price,
        variantId: lineItem.variant.id?.toString(),
      },
    }
  })

  const wishlist = WishlistResponseSchema.parse({
    id: shoppingList.id,
    items,
    itemCount: items.length,
  })
  return { ...wishlist, version: shoppingList.version }
}
