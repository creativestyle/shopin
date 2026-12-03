import type { ImageSource } from '@core/integration-kit'

/**
 * Contentful's Images API (`./images`, pure: client components bundle it): width, quality and WebP.
 * @see https://www.contentful.com/developers/docs/references/images-api/
 */
export const images: readonly ImageSource[] = [
  {
    hosts: ['images.ctfassets.net'],
    loader: ({ src, width, quality = 80 }) => {
      const params = new URLSearchParams({
        w: String(Math.round(width)),
        q: String(quality),
        fm: 'webp',
      })
      return `${src}${src.includes('?') ? '&' : '?'}${params}`
    },
  },
]
