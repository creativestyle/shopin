import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { getPathname } from '@/lib/navigation'
import { ContentPage } from '@/features/content/content-page'
import { LocalizedPageRedirect } from '@/features/content/localized-page-redirect'
import { buildContentPageMetadata } from '@/features/content/build-content-page-metadata'
import { getContentPage } from '@/features/content/get-content-page'
import { findLocalizedContentSlug } from '@/features/content/find-localized-content-slug'
import { isHomepageSlug } from '@/features/content/homepage-slug'
import { tryGetSiteBaseUrl } from '@/lib/request-context/site'
import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'

/** Paths with a file extension (e.g. .html, .json) are not CMS pages — 404. */
function hasFileExtension(slug: string): boolean {
  const lastSegment = slug.includes('/')
    ? slug.slice(slug.lastIndexOf('/') + 1)
    : slug
  return lastSegment.includes('.')
}

function getCmsSlug(pageSegments: string[] | undefined): string | null {
  const slug = pageSegments?.length ? pageSegments.join('/') : null
  if (!slug || hasFileExtension(slug)) {
    return null
  }
  return slug
}

/** This locale's path of a CMS page found by another locale's slug (`about` → `/ueber-uns`), or null. */
async function findLocalizedPath(
  slug: string,
  locale: string
): Promise<string | null> {
  const localizedSlug = await findLocalizedContentSlug(slug, locale)
  if (!localizedSlug) {
    return null
  }
  const href = isHomepageSlug(localizedSlug) ? '/' : `/${localizedSlug}`
  return getPathname({ href, locale })
}

async function notFoundMetadata(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'notFound' })
  return { title: t('title') }
}

// Generated on first request and cached; no request-time API (headers, cookies, searchParams) may be read below
export function generateStaticParams() {
  return []
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; locale: string; page: string[] }>
}): Promise<Metadata> {
  const { variant, locale, page } = await params
  // A path that bypassed the proxy (/.well-known/…): the layout answers 404
  if (!initRouteContext({ variant, locale })) {
    return {}
  }
  const cmsSlug = getCmsSlug(page)
  if (!cmsSlug) {
    return notFoundMetadata(locale)
  }

  try {
    const [pageData, baseUrl] = await Promise.all([
      getContentPage(cmsSlug),
      tryGetSiteBaseUrl(),
    ])
    return buildContentPageMetadata({
      pageData,
      localePrefix: locale,
      baseUrl,
    })
  } catch (error) {
    if (
      !(error instanceof BffUnreachableError) &&
      (await findLocalizedPath(cmsSlug, locale))
    ) {
      return { robots: 'noindex, follow' }
    }
    return notFoundMetadata(locale)
  }
}

export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string; page: string[] }>
}) {
  const { variant, locale, page } = await params
  const cmsSlug = initRouteContext({ variant, locale }) && getCmsSlug(page)
  if (!cmsSlug) {
    notFound()
  }

  try {
    await getContentPage(cmsSlug)
  } catch (error) {
    if (error instanceof BffUnreachableError) {
      notFound()
    }
    // Another locale's slug (e.g. /de/about after the locale redirect) goes to this locale's page
    const localizedPath = await findLocalizedPath(cmsSlug, locale)
    if (!localizedPath) {
      notFound()
    }
    return <LocalizedPageRedirect href={localizedPath} />
  }

  return <ContentPage slug={cmsSlug} />
}
