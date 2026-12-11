import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import type { MockApi } from '../client/client.module'
import { createShopinBasicPrice } from './shopin-basic-price'
import {
  createShopinProductDetails,
  getShopinProductVariantSummary,
} from './shopin-product-details'
import { generateSeed } from '../helpers/generateSeed'

type Faker = ReturnType<MockApi['getFaker']>

// Possible attribute values for mock products
// Using commercetools format "Label:#hexcode" for colors
const COLORS = [
  'Red:#FF0000',
  'Blue:#0000FF',
  'Black:#000000',
  'White:#FFFFFF',
  'Green:#008000',
  'Yellow:#FFFF00',
  'Pink:#FFC0CB',
  'Gray:#808080',
]
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const MATERIALS = ['Cotton', 'Polyester', 'Leather', 'Wool', 'Silk', 'Denim']
const BRANDS = [
  'Nike',
  'Adidas',
  'Puma',
  'Reebok',
  'Under Armour',
  'New Balance',
]

export interface MockProductAttributes {
  color: string
  size: string
  material: string
  brand: string
}

export interface ProductCardWithAttributes extends ProductCardResponse {
  attributes: MockProductAttributes
}

export function createShopinProductCardList(
  faker: Faker,
  count: number = 16
): ProductCardWithAttributes[] {
  return faker.helpers.multiple(
    () => {
      const name = faker.commerce.productName()
      const price = createShopinBasicPrice(faker)

      return {
        id: faker.string.uuid(),
        slug: faker.helpers.slugify(name).toLocaleLowerCase(),
        name,
        price,
        image: { src: '/images/product-image.png', alt: name },
        attributes: {
          color: faker.helpers.arrayElement(COLORS),
          size: faker.helpers.arrayElement(SIZES),
          material: faker.helpers.arrayElement(MATERIALS),
          brand: faker.helpers.arrayElement(BRANDS),
        },
      }
    },
    { count }
  )
}

/** A product the mock lists in two categories, neither inside the other. */
export const PRODUCT_IN_TWO_CATEGORIES = {
  slug: 'e2e-product-in-two-categories',
  categorySlugs: ['e2e-category-a', 'e2e-category-b'],
}

/**
 * The card of the product page at `slug`: seeded by slug like the mock
 * ProductService, so its name and price match that page. Re-seeds faker, so
 * call it only after all other generation is done.
 */
export function createShopinProductCardForSlug(
  faker: Faker,
  slug: string
): ProductCardWithAttributes {
  faker.seed(generateSeed(slug))
  const { id, name, price } = createShopinProductDetails(faker)
  return {
    id,
    slug,
    name,
    price,
    image: { src: '/images/product-image.png', alt: name },
    attributes: {
      color: faker.helpers.arrayElement(COLORS),
      size: faker.helpers.arrayElement(SIZES),
      material: faker.helpers.arrayElement(MATERIALS),
      brand: faker.helpers.arrayElement(BRANDS),
    },
  }
}

/** Re-seeds faker, so call it only after all other generation is done; `keep` says which variants the store sells. */
export function withShopinVariantSummary<T extends ProductCardResponse>(
  faker: Faker,
  cards: T[],
  keep?: (slug: string, variantId: string) => boolean
): T[] {
  return cards.map((card) => ({
    ...card,
    ...getShopinProductVariantSummary(
      faker,
      card.slug,
      keep && ((variantId) => keep(card.slug, variantId))
    ),
  }))
}
