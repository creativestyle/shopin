import type { ImageLoader } from '@core/integration-kit'
// Relative, not `@/lib`: next.config.ts imports this file, and its loader resolves `@/` from this file's folder
import { imageSources } from './images.generated'

/** Every configured host the browser loads images from, once (for preconnect hints). */
export const imageHosts = [
  ...new Set(imageSources.filter((s) => s.loader).flatMap((s) => s.hosts)),
]

/**
 * next.config's `images.remotePatterns`: the exact hosts of the sources without a loader (no subdomains: on shared
 * storage those belong to anyone), within each source's `pathname`.
 */
export const optimizerPatterns = imageSources
  .filter((s) => !s.loader)
  .flatMap(({ hosts, pathname = '/**' }) =>
    hosts.map((hostname) => ({
      protocol: 'https' as const,
      hostname,
      pathname,
    }))
  )

/** A `remotePatterns` path glob as Next reads it: `**` any number of segments, `*` part of one segment. */
function pathGlob(glob: string): RegExp {
  const part = (p: string) =>
    p
      .split('*')
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^/]*')
  return new RegExp(`^${glob.split('**').map(part).join('.*')}$`)
}

/**
 * next/image props for `src`: the loader of the integration that hosts it, or none (Next's optimizer) when that
 * integration has no loader and `src` is within its `optimizerPatterns`; unoptimised (as given, no srcset) for any
 * other absolute URL; none for local images.
 */
export function imageProps(
  src: string
): { loader: ImageLoader } | { unoptimized: true } | Record<string, never> {
  let url: URL
  try {
    url = new URL(src.startsWith('//') ? `https:${src}` : src)
  } catch {
    return {}
  }
  const host = url.hostname
  // A loader serves the host's subdomains too; the optimizer only the exact host, as optimizerPatterns allow
  const source = imageSources.find((s) =>
    s.hosts.some((h) => host === h || (s.loader && host.endsWith(`.${h}`)))
  )
  if (source?.loader) {
    return { loader: source.loader }
  }
  // The optimizer fetches only what optimizerPatterns allow; anything else would answer 400
  if (
    source &&
    url.protocol === 'https:' &&
    pathGlob(source.pathname ?? '/**').test(url.pathname)
  ) {
    return {}
  }
  return { unoptimized: true }
}
