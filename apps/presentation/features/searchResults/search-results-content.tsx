'use client'

import { useTranslations } from 'next-intl'
import { ITEMS_PER_PAGE } from '@config/constants'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { ProductGrid } from '@/components/ui/product-grid'
import { AddToCart } from '@/features/cart/cart-add-to-cart'
import { Pagination } from '@/components/ui/pagination'
import { ProductCollectionToolbarWrapper } from '@/features/productCollection/product-collection-toolbar-wrapper'
import { ActiveFilters } from '@/features/productCollection/active-filters'
import type { PlpSearchParams } from '@/features/productCollection/parse-search-params'
import {
  ListingNavigationProvider,
  ListingResults,
  useListingNavigation,
} from '@/features/productCollection/listing-navigation'
import { useFilterState } from '@/features/productCollection/use-filter-params'
import { Button } from '@/components/ui/button'
import { Link } from '@/lib/navigation'
import { ResultCountStatus } from './result-count-status'

interface SearchResultsContentProps {
  locale: string
  query: string
  /** The page of results the server rendered for `query` and `listing` */
  results: ProductSearchResponse
  listing: PlpSearchParams
}

export function SearchResultsContent(props: SearchResultsContentProps) {
  return (
    <ListingNavigationProvider>
      <Results {...props} />
    </ListingNavigationProvider>
  )
}

function Results({
  locale,
  query,
  results,
  listing,
}: SearchResultsContentProps) {
  const t = useTranslations('searchResults')
  const tCollection = useTranslations('productCollection')
  const { page, sort, filters, saleOnly, priceMin, priceMax } = listing
  // The controls show what the shopper last asked for, before its page is in
  const asked = useFilterState('search')
  const { goToPage } = useListingNavigation()
  const { products, facets, priceRange, total, maxPageableResults } = results

  // A search may serve only its first results: no page past them, and a later one shows as the last
  const totalPages = Math.ceil(
    Math.min(total, maxPageableResults ?? total) / ITEMS_PER_PAGE
  )
  const filtered =
    saleOnly ||
    priceMin !== undefined ||
    priceMax !== undefined ||
    Object.values(filters ?? {}).some((values) => values.length > 0)

  return (
    <>
      <ProductCollectionToolbarWrapper
        listing='search'
        currentSort={asked.currentSort}
        facets={facets}
        currentFilters={asked.currentFilters}
        saleOnly={asked.saleOnly}
        priceRange={priceRange}
        currentPriceMin={asked.priceMin}
        currentPriceMax={asked.priceMax}
        showCategoriesButton={false}
        className='mb-4'
      />

      <ActiveFilters
        facets={facets}
        saleOnly={asked.saleOnly}
        currentPriceMin={asked.priceMin}
        currentPriceMax={asked.priceMax}
        priceRange={priceRange}
      />

      <ResultCountStatus
        total={total}
        resultsKey={JSON.stringify([
          query,
          sort,
          filters,
          saleOnly,
          priceMin,
          priceMax,
        ])}
      />

      <ListingResults>
        {products.length === 0 && filtered && (
          <div className='flex flex-col items-center justify-center py-24 text-center'>
            <p className='mb-2 text-lg font-bold text-gray-950'>
              {tCollection('filters.noResultsTitle')}
            </p>
            <p className='text-sm text-gray-500'>
              {tCollection('filters.noResultsMessage')}
            </p>
          </div>
        )}

        {products.length === 0 && !filtered && (
          <div className='flex flex-col items-center gap-8 py-12 text-center'>
            <p className='text-[36px] font-normal wrap-anywhere text-gray-950'>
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

        {products.length > 0 && (
          <ProductGrid
            products={products}
            locale={locale}
            eagerCount={4}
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
        )}

        {totalPages > 1 && (
          <Pagination
            onPaginationChange={goToPage}
            currentPage={Math.min(page, totalPages)}
            totalPages={totalPages}
            className='my-12'
          />
        )}
      </ListingResults>
    </>
  )
}
