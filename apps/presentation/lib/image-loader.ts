import type { ImageLoader } from '@core/integration-kit'
import { imageSources } from '@/lib/images.generated'

/** Every configured image host, once (for preconnect hints). */
export const imageHosts = [...new Set(imageSources.flatMap((s) => s.hosts))]

/**
 * next/image props for `src`: the loader of the integration that hosts it, unoptimised (as given, no srcset) for any
 * other absolute URL, and none (Next's own optimizer) for local images.
 */
export function imageProps(
  src: string
): { loader: ImageLoader } | { unoptimized: true } | Record<string, never> {
  let host: string
  try {
    host = new URL(src.startsWith('//') ? `https:${src}` : src).hostname
  } catch {
    return {}
  }
  const loader = imageSources.find((s) =>
    s.hosts.some((h) => host === h || host.endsWith(`.${h}`))
  )?.loader
  return loader ? { loader } : { unoptimized: true }
}
