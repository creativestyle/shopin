import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import { generateSeed } from '../helpers/generateSeed'

/** Products with fixed units sold, the only ones listed on `categorySlug`; see the README. */
export const BEST_SELLERS = {
  categorySlug: 'e2e-best-sellers',
  most: 'e2e-units-most',
  tieNewer: 'e2e-units-tie-newer',
  tieOlder: 'e2e-units-tie-older',
  fewest: 'e2e-units-fewest',
} as const

const UNITS: Record<string, number> = {
  [BEST_SELLERS.most]: 40,
  [BEST_SELLERS.tieNewer]: 25,
  [BEST_SELLERS.tieOlder]: 25,
  [BEST_SELLERS.fewest]: 5,
}

/** Units sold in the period: a fixture's own, else a number from the product's id (no faker draw, so nothing else shifts) */
export function unitsSold({
  id,
  slug,
}: Pick<ProductCardResponse, 'id' | 'slug'>): number {
  return UNITS[slug] ?? generateSeed(`units-sold-${id}`) % 500
}
