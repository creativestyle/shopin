import { getCategorySlugFromPath } from '@config/constants'
import type { BaseLink } from '@core/contracts/core/link'
import type { MainNavigationResponse } from '@core/contracts/navigation/main-navigation'
import type { Recording } from './recording'

type Link = BaseLink & { children?: Link[] }
const categorySlugs = (links: Link[]): string[] =>
  links.flatMap((link) => {
    const slug = getCategorySlugFromPath(link.href)
    return [...(slug ? [slug] : []), ...categorySlugs(link.children ?? [])]
  })

/**
 * The product and category a recording runs against: a category of the navigation, at any depth, that lists a
 * product, with that product. `firstProductSlug` answers undefined for a category with none.
 */
export async function discoverFixture(
  navigation: MainNavigationResponse,
  firstProductSlug: (collectionSlug: string) => Promise<string | undefined>
): Promise<Recording['fixture']> {
  const collectionSlugs = categorySlugs(navigation.items)
  if (collectionSlugs.length === 0) {
    throw new Error(
      'The commercetools project has no category: recording needs one that lists a product'
    )
  }
  for (const collectionSlug of collectionSlugs) {
    const productSlug = await firstProductSlug(collectionSlug)
    if (productSlug) {
      return { productSlug, collectionSlug }
    }
  }
  throw new Error(
    'No category of the commercetools project lists a product: recording needs one'
  )
}
