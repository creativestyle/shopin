import { getTranslations } from 'next-intl/server'
import { MAX_SEARCH_QUERY_LENGTH } from '@config/constants'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import { Breadcrumbs } from '@/components/ui/breadcrumbs'
import { ErrorDisplay } from '@/components/ui/error-display'
import { StandardContainer } from '@/components/ui/standard-container'
import { PageErrorState } from '@/components/page-error-state'
import { LISTING_HEADING_ID } from '@/features/productCollection/listing-heading'
import { getPageError } from '@/lib/error-translation-keys'
import { HttpError } from '@/lib/error-utils'
import { SITE_NAME } from '@/features/seo/site-metadata'
import { getSearchResults } from './get-search-results'
import { searchQueryProblem } from './search-query'
import { SearchResultsContent } from './search-results-content'

interface SearchResultsPageProps {
  locale: string
  query: string
  listing: PlpSearchParams
}

export async function SearchResultsPage({
  locale,
  query,
  listing,
}: SearchResultsPageProps) {
  const t = await getTranslations('searchResults')
  const breadcrumbs = [{ label: t('breadcrumb'), path: '/search' }]
  const problem = searchQueryProblem(query)

  let results: ProductSearchResponse | null = null
  let error: { message: string; retryable: boolean } | null = null
  if (!problem) {
    try {
      results = await getSearchResults(query, listing)
    } catch (err) {
      const pageError = await getPageError(err, () => getTranslations('common'))
      // A failing search says so; a rate limit asks the shopper to wait instead
      const searchFailed =
        pageError.retryable && HttpError.getStatusCode(err) !== 429
      error = {
        ...pageError,
        message: searchFailed ? t('loadError') : pageError.message,
      }
    }
  }

  return (
    <StandardContainer className='py-4'>
      {/* Arrives with the results, so the route announcer says the term then; the same text as the metadata's */}
      <title>{`${problem ? t('breadcrumb') : t('metaTitle', { query })} | ${SITE_NAME}`}</title>
      <Breadcrumbs
        crumbs={breadcrumbs}
        className='pb-4'
      />

      <h1
        id={LISTING_HEADING_ID}
        tabIndex={-1}
        className='mb-6 flex flex-col items-center text-center wrap-anywhere outline-none lg:block'
      >
        {problem ? (
          // A refused term stays out of the heading: a long one would push its message off a phone's screen
          <span className='text-[36px] font-normal text-gray-950'>
            {t('breadcrumb')}
          </span>
        ) : (
          <>
            <span className='text-base font-normal text-gray-500'>
              {t('titlePrefix')}{' '}
            </span>
            <span className='text-[36px] font-normal text-gray-950'>
              &ldquo;{query}&rdquo;
            </span>
            {results && (
              <span className='text-base font-normal text-gray-500'>
                {' '}
                ({t('resultCount', { count: results.total })})
              </span>
            )}
          </>
        )}
      </h1>

      {problem && (
        <ErrorDisplay
          centered
          className='py-12'
        >
          {t(`errors.${problem}`, { max: MAX_SEARCH_QUERY_LENGTH })}
        </ErrorDisplay>
      )}

      {error && (
        <div className='py-12'>
          <PageErrorState retryable={error.retryable}>
            {error.message}
          </PageErrorState>
        </div>
      )}

      {results && (
        <SearchResultsContent
          locale={locale}
          query={query}
          results={results}
          listing={listing}
        />
      )}
    </StandardContainer>
  )
}
