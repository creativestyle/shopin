import type { MockApi } from '../client/client.module'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type {
  ProductGalleryMedia,
  ProductGalleryResponse,
} from '@core/contracts/product/product-gallery'

type Faker = ReturnType<MockApi['getFaker']>

const image = (alt: string): ProductGalleryMedia => ({
  type: 'image',
  src: '/images/product-image.png',
  alt,
})

export function createShopinProductGallery(
  faker: Faker,
  name: string,
  variantId?: string
): ProductGalleryResponse {
  const baseImages = faker.helpers.multiple(() => image(name), {
    count: { min: 2, max: 6 },
  })
  const vIdx = variantId ? Number(variantId) - 1 : -1
  const media =
    vIdx >= 0
      ? [image(`${name} variant ${vIdx + 1}`), ...baseImages]
      : baseImages
  return { media }
}

/** The mock's product with a 360° view in its gallery; the mock CMS links more media to it. See the README. */
export const PRODUCT_MEDIA = {
  product: 'e2e-product-with-media',
} as const

const SPIN_FRAMES = Array.from(
  { length: 24 },
  (_, i) => `/images/product-media/spin-${String(i + 1).padStart(2, '0')}.svg`
)

/** The product page's data with the fixture's gallery: an image, the 360° view, another image. */
export function withProductMedia(
  product: ProductDetailsResponse,
  slug: string
): ProductDetailsResponse {
  if (slug !== PRODUCT_MEDIA.product) {
    return product
  }
  return {
    ...product,
    gallery: {
      media: [
        image(product.name),
        { type: 'spin', frames: SPIN_FRAMES, alt: product.name },
        image(`${product.name} from above`),
      ],
    },
  }
}
