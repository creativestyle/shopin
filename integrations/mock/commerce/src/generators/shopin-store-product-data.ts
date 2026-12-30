import type { BasicPriceResponse } from '@core/contracts/core/basic-price'
import type { PageSeo } from '@core/contracts/page/page'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import { paragraphDocument } from './shopin-product-content'

/** The mock's store-specific product data (store = language), listed first on `categorySlug`; see the README. */
export const STORE_PRODUCT_DATA = {
  categorySlug: 'e2e-store-product-data',
  /** The en-US store has a published tailoring of it; the de-DE store shows its own data */
  tailoredProduct: 'e2e-tailored-product',
  /** Priced per store, as each store's distribution channel prices it */
  storePricedProduct: 'e2e-store-priced-product',
} as const

/** A store's published tailoring of a product: the fields it sets replace the product's own. */
interface StoreTailoring {
  name: string
  description: string
  metaTitle: string
  images: { src: string; alt: string }[]
}

const STORE_TAILORINGS: Record<string, Record<string, StoreTailoring>> = {
  'en-US': {
    [STORE_PRODUCT_DATA.tailoredProduct]: {
      name: 'Commuter Bike US Edition',
      description:
        'The US store edition of our commuter bike, with fenders and a rear rack for city rides.',
      metaTitle: 'Commuter Bike US Edition, only in the US store',
      images: [
        {
          src: '/images/placeholder.svg',
          alt: 'Commuter Bike US Edition with fenders and rear rack',
        },
      ],
    },
  },
}

// Minor units of the store's currency, as each store's distribution channel prices it
const STORE_PRICES: Record<string, Record<string, number>> = {
  [STORE_PRODUCT_DATA.storePricedProduct]: { 'en-US': 12900, 'de-DE': 9900 },
}

function storeTailoring(
  language: string,
  slug: string
): StoreTailoring | undefined {
  return STORE_TAILORINGS[language]?.[slug]
}

/** The store's price of the product at `slug` in minor units, if the store prices it on its own. */
export function storePriceInCents(
  language: string,
  slug: string
): number | undefined {
  return STORE_PRICES[slug]?.[language]
}

// A store's own price is a plain one: no discount, earlier or recommended price
function storePrice(
  price: BasicPriceResponse | undefined,
  priceInCents: number
): BasicPriceResponse {
  return {
    regularPriceInCents: priceInCents,
    fractionDigits: price?.fractionDigits ?? 2,
    currency: price?.currency ?? 'EUR',
  }
}

/** The card with the store's tailoring (name, first image) and price over it. */
export function withStoreCardData<T extends ProductCardResponse>(
  card: T,
  language: string
): T {
  const tailoring = storeTailoring(language, card.slug)
  const priceInCents = storePriceInCents(language, card.slug)
  return {
    ...card,
    ...(tailoring && {
      name: tailoring.name,
      image: tailoring.images[0] ?? card.image,
    }),
    ...(priceInCents !== undefined && {
      price: storePrice(card.price, priceInCents),
    }),
  }
}

/** The product page's data with the store's tailoring (name, description, gallery, meta title) and price over it. */
export function withStoreProductData(
  product: ProductDetailsResponse,
  slug: string,
  language: string
): { product: ProductDetailsResponse; seo?: PageSeo } {
  const tailoring = storeTailoring(language, slug)
  const priceInCents = storePriceInCents(language, slug)
  return {
    product: {
      ...product,
      ...(tailoring && {
        name: tailoring.name,
        description: paragraphDocument(tailoring.description),
        gallery: {
          media: tailoring.images.map((image) => ({
            type: 'image' as const,
            ...image,
          })),
        },
      }),
      ...(priceInCents !== undefined && {
        price: storePrice(product.price, priceInCents),
        // A discount badge would contradict the plain price
        badges: product.badges?.filter((b) => !b.text.startsWith('-')),
      }),
    },
    ...(tailoring && { seo: { metaTitle: tailoring.metaTitle } }),
  }
}
