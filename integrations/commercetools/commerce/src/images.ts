import type { ImageSource } from '@core/integration-kit'

/**
 * The commercetools CDN keeps size variants of each image, named by a suffix before the extension.
 * @see https://docs.commercetools.com/api/projects/products#image
 */
const SIZES = [
  { maxWidth: 50, suffix: '-thumb' },
  { maxWidth: 150, suffix: '-small' },
  { maxWidth: 400, suffix: '-medium' },
  { maxWidth: 700, suffix: '-large' },
] as const

/** Product image hosts (`./images`, pure: client components bundle it) */
export const images: readonly ImageSource[] = [
  // The commercetools image CDN
  {
    hosts: ['images.eu-central-1.aws.commercetools.com'],
    loader: ({ src, width }) => {
      const suffix =
        SIZES.find(({ maxWidth }) => width <= maxWidth)?.suffix ?? '-zoom'
      // Keeps the extension, query and fragment around the suffix; extensionless URLs stay as they are
      return src.replace(/(\.[^./?#]+)(\?[^#]*)?(#.*)?$/, `${suffix}$1$2$3`)
    },
  },
  // The sample data's images: plain storage without size variants, so Next's optimizer sizes them; its bucket only
  {
    hosts: ['storage.googleapis.com'],
    pathname: '/merchant-center-europe/sample-data/**',
  },
]
