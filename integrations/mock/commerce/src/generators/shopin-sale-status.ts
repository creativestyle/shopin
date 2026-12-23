import type {
  VariantReference,
  VariantSaleStatus,
} from '@core/contracts/product/variant-sale-status'

/** A product the shop no longer sells; the mock cart still takes it, so an order can hold it. */
export const DISCONTINUED_PRODUCT_ID = 'e2e-discontinued-product'

/** A product whose variants track stock: variant 1 has some, variant 2 is sold out. */
export const LIMITED_STOCK_PRODUCT_ID = 'e2e-limited-stock-product'

/** Stock per variant id of the products that track it; every other product tracks none */
export const SHOPIN_STOCK: Readonly<
  Record<string, Readonly<Record<string, number>>>
> = {
  [LIMITED_STOCK_PRODUCT_ID]: { '1': 5, '2': 0 },
}

/** The fixtures' sale status; any other product is sold and tracks no stock. */
export function getShopinSaleStatus({
  productId,
  variantId,
}: VariantReference): VariantSaleStatus {
  if (productId === DISCONTINUED_PRODUCT_ID) {
    return { sold: false }
  }
  const stock = SHOPIN_STOCK[productId]
  if (!stock) {
    return { sold: true }
  }
  const availableQuantity = stock[variantId ?? '1']
  // A variant the product no longer has
  return availableQuantity === undefined
    ? { sold: false }
    : { sold: true, availableQuantity }
}

/** Products with stock on their page and in the cart, by slug (see the README). */
export const STOCK_PRODUCTS = {
  /** Its default variant has PARTLY_SOLD_OUT_STOCK left; every other variant is sold out */
  partlySoldOut: 'e2e-partly-sold-out',
  /** Every variant is sold out */
  soldOut: 'e2e-sold-out',
  /** Its default variant has one unit left, every other is sold out: two shoppers race for it */
  lastUnit: 'e2e-last-unit',
} as const

/** Units left of the partly sold-out product's default variant */
export const PARTLY_SOLD_OUT_STOCK = 2

/** Whether the slug is one of STOCK_PRODUCTS. */
export function isStockProductSlug(slug: string): boolean {
  return (Object.values(STOCK_PRODUCTS) as string[]).includes(slug)
}

// Stock the test hook set, by slug and variant id; it wins over the fixture's until cleared
const slugStockOverrides = new Map<string, number>()
const overrideKey = (slug: string, variantId: string) =>
  JSON.stringify([slug, variantId])

/** Sets a stock fixture variant's stock (shared by every cart and page of the process); undefined restores the fixture's. */
export function setSlugStock(
  slug: string,
  variantId: string,
  availableQuantity: number | undefined
): void {
  if (availableQuantity === undefined) {
    slugStockOverrides.delete(overrideKey(slug, variantId))
  } else {
    slugStockOverrides.set(overrideKey(slug, variantId), availableQuantity)
  }
}

/** A variant's stock of a slug fixture; undefined for any other product (no stock tracked). */
export function getSlugStock(
  slug: string,
  variantId: string,
  defaultVariantId: string
): number | undefined {
  const overridden = isStockProductSlug(slug)
    ? slugStockOverrides.get(overrideKey(slug, variantId))
    : undefined
  if (overridden !== undefined) {
    return overridden
  }
  if (slug === STOCK_PRODUCTS.soldOut) {
    return 0
  }
  if (slug === STOCK_PRODUCTS.partlySoldOut) {
    return variantId === defaultVariantId ? PARTLY_SOLD_OUT_STOCK : 0
  }
  if (slug === STOCK_PRODUCTS.lastUnit) {
    return variantId === defaultVariantId ? 1 : 0
  }
  return undefined
}
