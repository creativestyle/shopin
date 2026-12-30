import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { SEARCH_PARAM_QUERY } from '@config/constants'
import { initRouteContext } from '@/lib/request-context/route-context'
import { parsePlpSearchParams } from '@/features/productCollection/parse-search-params'
import { SearchResultsPage } from '@/features/searchResults/search-results-page'
import {
  readSearchQuery,
  searchQueryProblem,
} from '@/features/searchResults/search-query'

type SearchParams = Record<string, string | string[] | undefined>

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ variant: string; locale: string }>
  searchParams: Promise<SearchParams>
}): Promise<Metadata> {
  const [{ variant, locale }, search] = await Promise.all([
    params,
    searchParams,
  ])
  initRouteContext({ variant, locale })
  const query = readSearchQuery(search[SEARCH_PARAM_QUERY])
  const t = await getTranslations('searchResults')
  // Results pages vary with whatever q says: crawlers may follow their links, never list them
  return {
    robots: 'noindex, follow',
    title: searchQueryProblem(query)
      ? t('breadcrumb')
      : t('metaTitle', { query }),
  }
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ variant: string; locale: string }>
  searchParams: Promise<SearchParams>
}) {
  const { variant, locale } = await params
  const search = await searchParams
  initRouteContext({ variant, locale })

  return (
    <SearchResultsPage
      locale={locale}
      query={readSearchQuery(search[SEARCH_PARAM_QUERY])}
      listing={parsePlpSearchParams(search, 'search')}
    />
  )
}
