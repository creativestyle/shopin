import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { markDegraded } from '@core/logger-config/request-record'
import { initRouteContext } from '@/lib/request-context/route-context'
import { redirect } from '@/lib/navigation'
import { ContentPage } from '@/features/content/content-page'
import { buildContentPageMetadata } from '@/features/content/build-content-page-metadata'
import { getContentPage } from '@/features/content/get-content-page'
import { findLocalizedContentSlug } from '@/features/content/find-localized-content-slug'
import { isHomepageSlug } from '@/features/content/homepage-slug'
import { tryGetSiteBaseUrl } from '@/lib/request-context/site'
import { BffUnreachableError } from '@/lib/bff/utils/bff-unreachable-error'
import { isRetryableError } from '@/lib/error-translation-keys'

type SearchParams = Record<string, string | string[] | undefined>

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

function toQueryString(searchParams: SearchParams): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    for (const v of Array.isArray(value) ? value : [value]) {
      if (v !== undefined) {
        query.append(key, v)
      }
    }
  }
  const qs = query.toString()
  return qs ? `?${qs}` : ''
}

async function notFoundMetadata(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'notFound' })
  return { title: t('title') }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; locale: string; page: string[] }>
}): Promise<Metadata> {
  const { variant, locale, page } = await params
  initRouteContext({ variant, locale })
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
  } catch {
    return notFoundMetadata(locale)
  }
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ variant: string; locale: string; page: string[] }>
  searchParams: Promise<SearchParams>
}) {
  const { variant, locale, page } = await params
  initRouteContext({ variant, locale })
  const cmsSlug = getCmsSlug(page)
  if (!cmsSlug) {
    notFound()
  }

  try {
    await getContentPage(cmsSlug)
  } catch (error) {
    if (isRetryableError(error)) {
      markDegraded()
    }
    if (error instanceof BffUnreachableError) {
      notFound()
    }
    // Another locale's slug (e.g. /de/about after the locale redirect) goes to this locale's page
    const localizedSlug = await findLocalizedContentSlug(cmsSlug, locale)
    if (!localizedSlug) {
      notFound()
    }
    const path = isHomepageSlug(localizedSlug) ? '/' : `/${localizedSlug}`
    redirect({ href: `${path}${toQueryString(await searchParams)}`, locale })
  }

  return <ContentPage slug={cmsSlug} />
}
