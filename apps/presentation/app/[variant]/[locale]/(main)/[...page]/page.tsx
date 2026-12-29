import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { getPathname } from '@/lib/navigation'
import { ContentPage } from '@/features/content/content-page'
import { LocalizedPageRedirect } from '@/features/content/localized-page-redirect'
import { localizedRedirectScript } from '@/features/content/localized-redirect-script'
import { buildContentPageMetadata } from '@/features/content/build-content-page-metadata'
import { getContentPage } from '@/features/content/get-content-page'
import { findLocalizedContentSlug } from '@/features/content/find-localized-content-slug'
import { isHomepageSlug } from '@/features/content/homepage-slug'
import { tryGetSiteBaseUrl } from '@/lib/request-context/site'
import { HttpError } from '@/lib/error-utils'
import { isSafeRelativePath } from '@/lib/safe-relative-path'
import { buildCanonicalUrl } from '@/lib/site-url'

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

/** This locale's slug and path of a CMS page found by another locale's slug (`about` → `/ueber-uns`), or null. */
async function findLocalizedPage(
  slug: string,
  locale: string
): Promise<{ slug: string; path: string } | null> {
  const localizedSlug = await findLocalizedContentSlug(slug, locale)
  if (!localizedSlug) {
    return null
  }
  const isHomepage = isHomepageSlug(localizedSlug)
  const href = isHomepage ? '/' : `/${localizedSlug}`
  // CMS data becomes the redirect target: never another host (`//evil.example`)
  if (!isSafeRelativePath(href)) {
    return null
  }
  return {
    slug: isHomepage ? '' : localizedSlug,
    path: getPathname({ href, locale }),
  }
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
    if (!HttpError.hasStatusCode(error, 404)) {
      // The page throws too and answers 500 through error.tsx, uncached; this only titles it
      const t = await getTranslations({ locale, namespace: 'common' })
      return { title: t('pageLoadErrorTitle') }
    }
    const localized = await findLocalizedPage(cmsSlug, locale)
    if (localized) {
      const [t, baseUrl] = await Promise.all([
        getTranslations({ locale, namespace: 'common' }),
        tryGetSiteBaseUrl(),
      ])
      // A canonical, not noindex: a crawler that runs no script still learns the page's address
      return {
        title: t('pageMovedTitle'),
        alternates: baseUrl
          ? { canonical: buildCanonicalUrl(baseUrl, locale, localized.slug) }
          : undefined,
      }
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
    // Only the BFF's own 404 means the page is missing: a failure throws (500 via error.tsx), so nothing is cached
    if (!HttpError.hasStatusCode(error, 404)) {
      throw error
    }
    // Another locale's slug (e.g. /de/about after the locale redirect) goes to this locale's page
    const localized = await findLocalizedPage(cmsSlug, locale)
    if (!localized) {
      notFound()
    }
    return (
      <>
        <script
          dangerouslySetInnerHTML={{
            __html: localizedRedirectScript(localized.path),
          }}
        />
        <LocalizedPageRedirect href={localized.path} />
      </>
    )
  }

  return <ContentPage slug={cmsSlug} />
}
