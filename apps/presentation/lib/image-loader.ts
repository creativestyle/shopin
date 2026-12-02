import type { ImageLoader } from '@core/integration-kit'
import { imageSources } from '@/lib/images.generated'

/** Every configured image host, once (for preconnect hints). */
export const imageHosts = [...new Set(imageSources.flatMap((s) => s.hosts))]

/** An image on a host no integration declares loads as given, unoptimised. */
const asIs: ImageLoader = ({ src }) => src

/**
 * next/image's loader for `src`: the one of the integration that hosts it, as given for any other absolute URL, and
 * undefined (Next's own optimizer) for local images.
 */
export function imageLoaderFor(src: string): ImageLoader | undefined {
  let host: string
  try {
    host = new URL(src.startsWith('//') ? `https:${src}` : src).hostname
  } catch {
    return undefined
  }
  return (
    imageSources.find((s) =>
      s.hosts.some((h) => host === h || host.endsWith(`.${h}`))
    )?.loader ?? asIs
  )
}
