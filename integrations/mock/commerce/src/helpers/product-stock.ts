import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { OutOfStockLine } from '@core/contracts/order/order-out-of-stock'
import { createShopinProductCardForSlug } from '../generators/shopin-product-cards'
import { getShopinProductVariantSummary } from '../generators/shopin-product-details'
import { getSlugStock, STOCK_PRODUCTS } from '../generators/shopin-sale-status'

/** The slug of a stock fixture, by its product id; carts know only the id. */
export function stockProductSlug(
  getFaker: () => Faker,
  productId: string
): string | undefined {
  return Object.values(STOCK_PRODUCTS).find(
    (slug) => createShopinProductCardForSlug(getFaker(), slug).id === productId
  )
}

/** A stock fixture's variant: its id (none asked: the default one), the default one's, and its stock. */
export type MockVariantStock = {
  variantId: string
  defaultVariantId: string
  availableQuantity: number
}

/**
 * A stock fixture's variant stock by product id (no variant: the default one); undefined for any other product,
 * the reorder fixtures (SHOPIN_STOCK) included: they stand for stock that ran out after the order.
 */
export function getMockStock(
  getFaker: () => Faker,
  productId: string,
  variantId?: string
): MockVariantStock | undefined {
  const slug = stockProductSlug(getFaker, productId)
  if (!slug) {
    return undefined
  }
  const defaultVariantId = getShopinProductVariantSummary(
    getFaker(),
    slug
  ).variantId
  const resolved = variantId ?? defaultVariantId
  const availableQuantity = getSlugStock(slug, resolved, defaultVariantId)
  return availableQuantity === undefined
    ? undefined
    : { variantId: resolved, defaultVariantId, availableQuantity }
}

/** The cart's lines that track stock with it as `maxQuantity`, at most CART_LINE_ITEM_MAX_QUANTITY, as on commercetools. */
export function withLineStock(
  getFaker: () => Faker,
  cart: CartResponse
): CartResponse {
  return {
    ...cart,
    lineItems: cart.lineItems.map((line) => {
      const stock = getMockStock(getFaker, line.productId, line.variantId)
      return stock
        ? {
            ...line,
            maxQuantity: Math.min(
              stock.availableQuantity,
              CART_LINE_ITEM_MAX_QUANTITY
            ),
          }
        : line
    }),
  }
}

/** The lines whose variant the cart holds more of, over all its lines, than its stock now, each with that stock. */
export function linesOutOfStock(
  getFaker: () => Faker,
  lines: CartResponse['lineItems']
): OutOfStockLine[] {
  const variants = lines.map((line) => ({
    line,
    stock: getMockStock(getFaker, line.productId, line.variantId),
  }))
  const inCart = (productId: string, variantId: string) =>
    variants
      .filter(({ line }) => line.productId === productId)
      .filter(({ stock }) => stock?.variantId === variantId)
      .reduce((sum, { line }) => sum + line.quantity, 0)
  return variants.flatMap(({ line, stock }) =>
    stock && inCart(line.productId, stock.variantId) > stock.availableQuantity
      ? [
          {
            lineItemId: line.id,
            availableQuantity: Math.min(
              stock.availableQuantity,
              CART_LINE_ITEM_MAX_QUANTITY
            ),
          },
        ]
      : []
  )
}
