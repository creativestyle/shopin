import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { initRouteContext } from '@/lib/request-context/route-context'
import { ContentPage } from '@/features/content/content-page'
import { buildContentPageMetadata } from '@/features/content/build-content-page-metadata'
import { getContentPage } from '@/features/content/get-content-page'
import { getHomepageSlugForLocale } from '@/features/content/homepage-slug'
import { tryGetSiteBaseUrl } from '@/lib/request-context/site'
import { JsonLd } from '@/features/seo/json-ld'
import { buildSiteJsonLd } from '@/features/seo/build-site-json-ld'
import { logger } from '@/lib/logger'

// Generated on first request and cached; no request-time API (headers, cookies, searchParams) may be read below
export function generateStaticParams() {
  return []
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}): Promise<Metadata> {
  const { variant, locale } = await params
  // A path that bypassed the proxy (/.well-known/…): the layout answers 404
  if (!initRouteContext({ variant, locale })) {
    return {}
  }
  try {
    const slug = getHomepageSlugForLocale(locale)
    const [pageData, baseUrl] = await Promise.all([
      getContentPage(slug),
      tryGetSiteBaseUrl(),
    ])
    return buildContentPageMetadata({
      pageData,
      localePrefix: locale,
      baseUrl,
    })
  } catch (error) {
    logger.error(
      {
        err: error,
      },
      'Failed to build homepage metadata'
    )
    return {}
  }
}

export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}) {
  const { variant, locale } = await params
  if (!initRouteContext({ variant, locale })) {
    notFound()
  }
  const slug = getHomepageSlugForLocale(locale)
  const siteJsonLd = buildSiteJsonLd({
    baseUrl: tryGetSiteBaseUrl(),
    localePrefix: locale,
  })

  return (
    <>
      {siteJsonLd.length > 0 && <JsonLd data={siteJsonLd} />}
      <ContentPage slug={slug} />
    </>
  )
}
