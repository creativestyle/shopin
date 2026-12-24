import { z } from 'zod'
import {
  ProductImageResponseSchema,
  type ProductImageResponse,
} from './product-image'

export const ProductGalleryImageSchema = ProductImageResponseSchema.extend({
  type: z.literal('image'),
})

export const ProductGalleryVideoSchema = z.object({
  type: z.literal('video'),
  src: z.string(),
  /** Shown before the video plays */
  poster: z.string().optional(),
  /** Names the video for assistive technology */
  alt: z.string(),
  /** A WebVTT file; on another host than the storefront, the browser fetches it, so that host must send CORS headers */
  captionsUrl: z.string().optional(),
})

/** A 360° view: its frames in turning order, the first one shown before it is opened. */
export const ProductGallerySpinSchema = z.object({
  type: z.literal('spin'),
  frames: z.array(z.string()).min(2),
  alt: z.string(),
})

export const ProductGalleryMediaSchema = z.discriminatedUnion('type', [
  ProductGalleryImageSchema,
  ProductGalleryVideoSchema,
  ProductGallerySpinSchema,
])

export const ProductGalleryResponseSchema = z.object({
  /** In the order the gallery shows them */
  media: z.array(ProductGalleryMediaSchema),
})

export type ProductGalleryImage = z.infer<typeof ProductGalleryImageSchema>
export type ProductGalleryVideo = z.infer<typeof ProductGalleryVideoSchema>
export type ProductGallerySpin = z.infer<typeof ProductGallerySpinSchema>
export type ProductGalleryMedia = z.infer<typeof ProductGalleryMediaSchema>
export type ProductGalleryResponse = z.infer<
  typeof ProductGalleryResponseSchema
>

/** The gallery's images, in order, without its videos and 360° views. */
export function galleryImages(
  media: readonly ProductGalleryMedia[]
): ProductImageResponse[] {
  return media.flatMap((item) =>
    item.type === 'image' ? [{ src: item.src, alt: item.alt }] : []
  )
}
