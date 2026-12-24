'use client'

import { useSyncExternalStore, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { ProductCollectionToolbarWrapper } from './product-collection-toolbar-wrapper'
import { ProductGrid } from '@/components/ui/product-grid'
import { AddToCart } from '@/features/cart/cart-add-to-cart'
import { Pagination } from '@/components/ui/pagination'
import { ActiveFilters } from './components/active-filters'
import {
  ListingNavigationProvider,
  ListingResults,
  useListingNavigation,
} from './listing-navigation'
import { useFilterState } from './use-filter-params'
import { CategoryTree } from './components/category-tree'
import type {
  CategoryTreeNode,
  PriceRange,
} from '@core/contracts/product-collection/product-collection'
import type { Facet } from '@core/contracts/product-collection/facet'
import type { ProductCardResponse } from '@core/contracts/product-collection/product-card'

interface ProductCollectionContentProps {
  products: ProductCardResponse[]
  facets?: Facet[]
  priceRange?: PriceRange
  categoryTree?: CategoryTreeNode[]
  currentCategoryId?: string
  currentPage: number
  totalPages: number
  locale: string
}

export function ProductCollectionContent(props: ProductCollectionContentProps) {
  return (
    <ListingNavigationProvider>
      <Listing {...props} />
    </ListingNavigationProvider>
  )
}

function Listing({
  products,
  facets,
  priceRange,
  categoryTree,
  currentCategoryId,
  currentPage,
  totalPages,
  locale,
}: ProductCollectionContentProps) {
  // The controls show what the shopper last asked for, before its page is in
  const {
    currentSort,
    currentFilters,
    saleOnly,
    priceMin: currentPriceMin,
    priceMax: currentPriceMax,
  } = useFilterState('category')
  const { goToPage } = useListingNavigation()
  const subscribe = useCallback((callback: () => void) => {
    window.addEventListener('storage', callback)
    return () => window.removeEventListener('storage', callback)
  }, [])
  const showCategories = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem('showCategories') === 'true',
    () => false
  )
  const setShowCategories = useCallback((value: boolean) => {
    sessionStorage.setItem('showCategories', value.toString())
    window.dispatchEvent(new StorageEvent('storage'))
  }, [])
  const t = useTranslations('productCollection')

  return (
    <>
      <ProductCollectionToolbarWrapper
        listing='category'
        currentSort={currentSort}
        facets={facets}
        currentFilters={currentFilters}
        saleOnly={saleOnly}
        priceRange={priceRange}
        currentPriceMin={currentPriceMin}
        currentPriceMax={currentPriceMax}
        showCategoriesButton={!!categoryTree && categoryTree.length > 0}
        showCategories={showCategories}
        onToggleCategories={() => setShowCategories(!showCategories)}
        className='mb-4'
      />
      <div className='flex gap-6'>
        {showCategories && categoryTree && categoryTree.length > 0 && (
          <CategoryTree
            categories={categoryTree}
            currentCategoryId={currentCategoryId}
          />
        )}
        <div className='flex-1'>
          <ActiveFilters
            facets={facets}
            saleOnly={saleOnly}
            currentPriceMin={currentPriceMin}
            currentPriceMax={currentPriceMax}
            priceRange={priceRange}
          />
          <ListingResults>
            {products.length === 0 ? (
              <div className='flex flex-col items-center justify-center py-24 text-center'>
                <p className='mb-2 text-lg font-bold text-gray-950'>
                  {t('filters.noResultsTitle' as Parameters<typeof t>[0])}
                </p>
                <p className='text-sm text-gray-500'>
                  {t('filters.noResultsMessage' as Parameters<typeof t>[0])}
                </p>
              </div>
            ) : (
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
                      variant='primary'
                      className='w-full'
                    />
                  ) : null
                }
              />
            )}
            {totalPages > 1 && (
              <Pagination
                onPaginationChange={goToPage}
                currentPage={currentPage}
                totalPages={totalPages}
                className='my-12'
              />
            )}
          </ListingResults>
        </div>
      </div>
    </>
  )
}
