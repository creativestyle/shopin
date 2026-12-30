import type { ProductGalleryMedia } from '@core/contracts/product/product-gallery'

/** A file as the CMS keeps it */
interface MockAsset {
  url: string
  contentType: string
  description: string
}

/** What an editor links to a product: a file, or a video with its poster */
type MockMediaEntry =
  | { kind: 'asset'; asset: MockAsset }
  | {
      kind: 'video'
      video: MockAsset
      poster?: MockAsset
      captions?: MockAsset
    }

/** The mock commerce's `e2e-product-with-media` (Recycled Metal Table), by its id */
const MEDIA_PRODUCT_ID = '0971dc4d-5b6f-4f71-a60b-38ee1a29d3fd'

/** The media linked to each product, by its commerce id, in the editor's order */
const PRODUCT_MEDIA: Record<string, MockMediaEntry[]> = {
  [MEDIA_PRODUCT_ID]: [
    {
      kind: 'video',
      video: {
        url: '/videos/product-media.webm',
        contentType: 'video/webm',
        description: 'Recycled Metal Table turning on the spot',
      },
      poster: {
        url: '/images/product-media/video-poster.svg',
        contentType: 'image/svg+xml',
        description: '',
      },
    },
    // A file the gallery cannot show: left out
    {
      kind: 'asset',
      asset: {
        url: '/files/recycled-metal-table-care.pdf',
        contentType: 'application/pdf',
        description: 'Care instructions',
      },
    },
    {
      kind: 'asset',
      asset: {
        url: '/images/placeholder.svg',
        contentType: 'image/svg+xml',
        description: 'Recycled Metal Table in a dining room',
      },
    },
  ],
}

function toGalleryMedia(entry: MockMediaEntry): ProductGalleryMedia[] {
  switch (entry.kind) {
    case 'asset':
      return entry.asset.contentType.startsWith('image/')
        ? [
            {
              type: 'image',
              src: entry.asset.url,
              alt: entry.asset.description,
            },
          ]
        : []
    case 'video':
      return [
        {
          type: 'video',
          src: entry.video.url,
          alt: entry.video.description,
          ...(entry.poster && { poster: entry.poster.url }),
          ...(entry.captions && { captionsUrl: entry.captions.url }),
        },
      ]
  }
}

/** The product's linked media the gallery can show, in the editor's order; a file of another type is left out. */
export function getProductMedia(productId: string): ProductGalleryMedia[] {
  return (PRODUCT_MEDIA[productId] ?? []).flatMap(toGalleryMedia)
}
