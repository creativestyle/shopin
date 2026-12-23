import type { RefCallback } from 'react'
import { matchesImageHost, type ImageLoader } from '@core/integration-kit'
// Relative, not `@/lib`: next.config.ts imports this file, and its loader resolves `@/` from this file's folder
import { imageSources } from './images.generated'

const CDN_URL = 'NEXT_PUBLIC_IMAGE_CDN_URL'
const CDN_HOSTS = 'NEXT_PUBLIC_IMAGE_CDN_HOSTS'

/**
 * The shop's image CDN: a URL pattern with `{width}` and `{url}` (the source), and the exact source hosts it may
 * resize. Read once; next.config.ts imports this file, so a malformed setting stops `next dev` and `next build`.
 */
function readImageCdn() {
  // Literal names: Next inlines NEXT_PUBLIC_ variables into client bundles only where they are written out
  const pattern = process.env.NEXT_PUBLIC_IMAGE_CDN_URL ?? ''
  const hosts = (process.env.NEXT_PUBLIC_IMAGE_CDN_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
  if (!pattern && !hosts.length) {
    return undefined
  }
  const once = (part: string) => pattern.split(part).length === 2
  if (
    !URL.canParse(pattern) ||
    new URL(pattern).protocol !== 'https:' ||
    !once('{width}') ||
    !once('{url}') ||
    // {url} last, not in a query or fragment: the source's own `?…&w=` or `#` would override or cut the width
    /[?#].*\{url\}/s.test(pattern) ||
    !pattern.endsWith('{url}')
  ) {
    throw new Error(
      `${CDN_URL} must be an https:// URL holding {width} and {url} once each, {url} last, not in a query or fragment`
    )
  }
  const bad = hosts.find((h) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h))
  if (!hosts.length || bad) {
    throw new Error(
      `${CDN_HOSTS} must list the source hosts ${CDN_URL} may resize, comma-separated host names without scheme, port, path or wildcard${bad ? `; got "${bad}"` : ''}`
    )
  }
  const loader: ImageLoader = ({ src, width }) =>
    pattern.replace('{width}', String(width)).replace('{url}', () => src)
  return { host: new URL(pattern).hostname, hosts: new Set(hosts), loader }
}

const cdn = readImageCdn()

/** Every image host the browser loads from, once (for preconnect hints); a bare domain stands for its subdomains. */
export const imageHosts = [
  ...new Set([
    ...imageSources.flatMap((s) =>
      s.hosts.filter((h) => h.split('.').length > 2)
    ),
    ...(cdn ? [cdn.host] : []),
  ]),
]

/**
 * next/image props for `src`: the loader of the integration that hosts it; else the image CDN's loader when `src`
 * is an https URL on one of its allowed hosts (exact: on shared storage a subdomain belongs to anyone), and
 * `src` itself if that fails; else unoptimised (no srcset). None for local images: only those use Next's optimizer.
 */
export function imageProps(
  src: string
):
  | { loader: ImageLoader; ref?: RefCallback<HTMLImageElement> }
  | { unoptimized: true }
  | Record<string, never> {
  let url: URL
  try {
    url = new URL(src.startsWith('//') ? `https:${src}` : src)
  } catch {
    return {}
  }
  const source = imageSources.find((s) =>
    matchesImageHost(s.hosts, url.hostname)
  )
  if (source) {
    return { loader: source.loader }
  }
  // No port, user or password; the CDN gets `url.href`, so dot segments resolve inside the source
  if (
    cdn &&
    src.startsWith('https://') &&
    url.href.startsWith(`https://${url.hostname}/`) &&
    cdn.hosts.has(url.hostname)
  ) {
    return {
      loader: ({ width }) => cdn.loader({ src: url.href, width }),
      // Not `onError`: with one, next/image sets `src` again on mount, a second request for an image still loading
      ref: (img: HTMLImageElement) => {
        // Once: no srcset means the original URL is already loading; a new `src` prop brings the CDN's srcset back
        const fallBack = () => {
          if (img.srcset) {
            img.removeAttribute('srcset')
            img.src = url.href
          }
        }
        // Failed before hydration. `currentSrc` rules out an old image still reported after a new `src` prop
        if (
          img.complete &&
          !img.naturalWidth &&
          img.currentSrc.endsWith(url.href)
        ) {
          fallBack()
        }
        img.addEventListener('error', fallBack)
        return () => img.removeEventListener('error', fallBack)
      },
    }
  }
  return { unoptimized: true }
}
