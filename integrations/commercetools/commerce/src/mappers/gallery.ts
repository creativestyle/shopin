import type { ProductVariantApiResponse } from '../schemas/product-variant'
import type { AssetApiResponse } from '../schemas/asset'
import type {
  ProductGalleryMedia,
  ProductGalleryResponse,
} from '@core/contracts/product/product-gallery'
import { getLocalizedString } from '../helpers/get-localized-string'

/** The tag that makes an asset's image sources the frames of a 360° view */
export const SPIN_ASSET_TAG = '360'

const sourcesOf = (asset: AssetApiResponse, kind: string) =>
  asset.sources
    .filter(({ contentType }) => contentType?.startsWith(kind))
    .map(({ uri }) => uri)

/** A 360° view, a video (its first image source the poster) or an image; any other asset is left out. */
function mapAsset(
  asset: AssetApiResponse,
  alt: string
): ProductGalleryMedia | undefined {
  const [image, ...moreImages] = sourcesOf(asset, 'image/')
  if (asset.tags?.includes(SPIN_ASSET_TAG)) {
    return image && moreImages.length > 0
      ? { type: 'spin', frames: [image, ...moreImages], alt }
      : undefined
  }
  const [video] = sourcesOf(asset, 'video/')
  if (video) {
    const [captionsUrl] = sourcesOf(asset, 'text/vtt')
    return {
      type: 'video',
      src: video,
      alt,
      ...(image && { poster: image }),
      ...(captionsUrl && { captionsUrl }),
    }
  }
  return image ? { type: 'image', src: image, alt } : undefined
}

/** The variant's images, then its assets in their order. */
export function mapVariantToGallery(
  variant: ProductVariantApiResponse,
  language: string,
  productName?: string
): ProductGalleryResponse {
  const images = (variant.images || []).map(
    (image, index): ProductGalleryMedia => ({
      type: 'image',
      src: image.url,
      alt:
        image.label ||
        (productName
          ? `${productName} ${index + 1}`
          : `Product image ${index + 1}`),
    })
  )
  const assets = (variant.assets || []).flatMap((asset) => {
    const alt =
      getLocalizedString(asset.name, language) ||
      getLocalizedString(asset.description, language) ||
      productName ||
      ''
    const media = mapAsset(asset, alt)
    return media ? [media] : []
  })
  return { media: [...images, ...assets] }
}
