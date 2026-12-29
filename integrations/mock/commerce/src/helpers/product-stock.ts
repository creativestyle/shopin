import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { CART_LINE_ITEM_MAX_QUANTITY } from '@config/constants'
import { linesAboveStock, type CartResponse } from '@core/contracts/cart/cart'
import type { OutOfStockLine } from '@core/contracts/order/order-out-of-stock'
import { createShopinProductCardForSlug } from '../generators/shopin-product-cards'
import { getShopinProductVariantSummary } from '../generators/shopin-product-details'
import {
  getSlugStock,
  setSlugStock,
  STOCK_PRODUCTS,
} from '../generators/shopin-sale-status'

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

/**
 * The cart's lines that track stock with it as `maxQuantity`, at most CART_LINE_ITEM_MAX_QUANTITY, as on commercetools,
 * and the variant they count against as `variantId` (none asked: the default one).
 */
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
            variantId: stock.variantId,
            maxQuantity: Math.min(
              stock.availableQuantity,
              CART_LINE_ITEM_MAX_QUANTITY
            ),
          }
        : line
    }),
  }
}

/** The lines above their stock now, by the rule the BFF checks before payment (linesAboveStock), each with that stock. */
export function linesOutOfStock(
  getFaker: () => Faker,
  cart: CartResponse
): OutOfStockLine[] {
  return [...linesAboveStock(withLineStock(getFaker, cart).lineItems)].map(
    ([lineItemId, availableQuantity]) => ({ lineItemId, availableQuantity })
  )
}

/** Takes the cart's lines off their variant's stock, as commercetools does in ReserveOnOrder mode. */
export function deductStock(getFaker: () => Faker, cart: CartResponse): void {
  for (const line of cart.lineItems) {
    const slug = stockProductSlug(getFaker, line.productId)
    const stock = getMockStock(getFaker, line.productId, line.variantId)
    if (slug && stock) {
      setSlugStock(
        slug,
        stock.variantId,
        Math.max(0, stock.availableQuantity - line.quantity)
      )
    }
  }
}
