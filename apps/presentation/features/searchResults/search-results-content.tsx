'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useProductSearch } from './hooks/use-product-search'
import { ProductGrid } from '@/components/ui/product-grid'
import { AddToCart } from '@/features/cart/cart-add-to-cart'
import { PaginationWrapper } from '@/components/ui/pagination-wrapper'
import { ProductCollectionToolbarWrapper } from '@/features/productCollection/product-collection-toolbar-wrapper'
import { ActiveFilters } from '@/features/productCollection/active-filters'
import { useFilterState } from '@/features/productCollection/use-filter-params'
import { LISTING_HEADING_ID } from '@/features/productCollection/listing-heading'
import { ITEMS_PER_PAGE, MIN_SEARCH_QUERY_LENGTH } from '@config/constants'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { Button } from '@/components/ui/button'
import { ErrorDisplay } from '@/components/ui/error-display'
import { Link } from '@/lib/navigation'

interface SearchResultsContentProps {
  locale: string
  query: string
}

export function SearchResultsContent({
  locale,
  query,
}: SearchResultsContentProps) {
  const t = useTranslations('searchResults')
  const {
    currentPage,
    currentSort,
    saleOnly,
    priceMin,
    priceMax,
    currentFilters,
  } = useFilterState('search')

  const searchOptions = useMemo(
    () => ({
      limit: ITEMS_PER_PAGE,
      page: currentPage,
      filters: currentFilters,
      priceMin,
      priceMax,
      sort: currentSort,
      saleOnly: saleOnly || undefined,
    }),
    [currentFilters, priceMin, priceMax, currentSort, saleOnly, currentPage]
  )

  const search = useProductSearch(query, searchOptions)
  const { isLoading, isError, retry } = search
  // Never another term's results; this term's stay while filters, sort or page load
  const results =
    !isError && search.resultsQuery === query ? search.results : null
  const isWaiting =
    query.length >= MIN_SEARCH_QUERY_LENGTH && !results && !isError

  const productCount = results?.total ?? 0
  const totalPages = Math.ceil(
    Math.min(productCount, results?.maxPageableResults ?? productCount) /
      ITEMS_PER_PAGE
  )

  return (
    <>
      <h1
        id={LISTING_HEADING_ID}
        tabIndex={-1}
        className='mb-6 flex flex-col items-center text-center outline-none lg:block'
      >
        <span className='text-base font-normal text-gray-500'>
          {t('titlePrefix')}{' '}
        </span>
        <span className='text-[36px] font-normal text-gray-950'>
          &ldquo;{query}&rdquo;
        </span>
        {results && (
          // An earlier search's count stays out of the heading's name, which takes focus after the last chip
          <span
            className='text-base font-normal text-gray-500'
            aria-hidden={!search.isCurrent || undefined}
          >
            {' '}
            ({productCount} {t('articles')})
          </span>
        )}
      </h1>

      <ProductCollectionToolbarWrapper
        listing='search'
        currentSort={currentSort}
        facets={results?.facets}
        currentFilters={currentFilters}
        saleOnly={saleOnly}
        priceRange={results?.priceRange}
        currentPriceMin={priceMin}
        currentPriceMax={priceMax}
        showCategoriesButton={false}
        className='mb-4'
      />

      <ActiveFilters
        facets={results?.facets}
        saleOnly={saleOnly}
        currentPriceMin={priceMin}
        currentPriceMax={priceMax}
        priceRange={results?.priceRange}
      />

      {/* Always rendered, so screen readers announce the message when it appears */}
      <div role='status'>
        {isWaiting && (
          <p className='py-12 text-center text-sm text-gray-500'>
            {t('loading')}
          </p>
        )}
      </div>

      {isError && (
        <div className='flex flex-col items-center gap-6 py-12'>
          <ErrorDisplay centered>{t('loadError')}</ErrorDisplay>
          <Button
            variant='secondary'
            scheme='black'
            onClick={() => {
              retry()
              // The button goes away while the retry loads: keep the shopper's place
              document.getElementById(MAIN_CONTENT_ID)?.focus()
            }}
          >
            {t('retry')}
          </Button>
        </div>
      )}

      {!isLoading && results && !results.products.length && (
        <div className='flex flex-col items-center gap-8 py-12 text-center'>
          <p className='text-[36px] font-normal text-gray-950'>
            {t('emptyTitle', { query })}
          </p>
          <p className='text-base text-gray-500'>{t('emptyMessage')}</p>
          <Button
            variant='secondary'
            scheme='black'
            asChild
          >
            <Link href='/'>{t('emptyCta')}</Link>
          </Button>
        </div>
      )}

      {results && results.products.length > 0 && (
        <div
          className={`transition-opacity duration-200 ${
            isLoading ? 'pointer-events-none opacity-50' : 'opacity-100'
          }`}
        >
          <ProductGrid
            products={results.products}
            locale={locale}
            renderCardActions={(product) =>
              product.price ? (
                <AddToCart
                  productId={product.id}
                  productSlug={product.slug}
                  productName={product.name}
                  variantId={product.variantId}
                  variantCount={product.variantCount}
                  className='w-full'
                />
              ) : null
            }
          />
          {totalPages > 1 && (
            <PaginationWrapper
              currentPage={Math.min(currentPage, totalPages)}
              totalPages={totalPages}
              className='my-12'
            />
          )}
        </div>
      )}
    </>
  )
}
