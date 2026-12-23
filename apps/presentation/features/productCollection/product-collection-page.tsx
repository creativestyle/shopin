import { notFound } from 'next/navigation'
import { getProductCollectionPage } from './get-product-collection-page'
import { Breadcrumbs } from '@/components/ui/breadcrumbs'
import { StandardContainer } from '@/components/ui/standard-container'
import { PageErrorState } from '@/components/page-error-state'
import { ProductCollectionContent } from './product-collection-content'
import {
  offeredSort,
  offeredSorts,
  type Filters,
} from '@core/contracts/product-collection/product-collection-page'
import { ITEMS_PER_PAGE, type ListingSortOption } from '@config/constants'
import { getTranslations } from 'next-intl/server'
import { getPageError } from '@/lib/error-translation-keys'
import { HttpError } from '@/lib/error-utils'
import { JsonLd } from '@/features/seo/json-ld'
import { buildBreadcrumbJsonLd } from '@/features/seo/build-breadcrumb-json-ld'
import { tryGetSiteBaseUrl } from '@/lib/request-context/site'

interface ProductCollectionPageProps {
  slug: string
  locale: string
  page: number
  sort: ListingSortOption
  filters?: Filters
  saleOnly?: boolean
  priceMin?: number
  priceMax?: number
  isDraft?: boolean
}

export async function ProductCollectionPage({
  slug,
  locale,
  page,
  sort,
  filters,
  saleOnly = false,
  priceMin,
  priceMax,
  isDraft = false,
}: ProductCollectionPageProps) {
  let productCollectionData = null
  let error: Awaited<ReturnType<typeof getPageError>> | null = null

  try {
    productCollectionData = await getProductCollectionPage(
      slug,
      page,
      ITEMS_PER_PAGE,
      sort,
      filters,
      saleOnly,
      priceMin,
      priceMax,
      isDraft
    )
  } catch (err) {
    if (HttpError.hasStatusCode(err, 404)) {
      notFound()
    }
    error = await getPageError(err, () => getTranslations('common'))
  }

  if (error) {
    return (
      <StandardContainer className='py-4'>
        <PageErrorState retryable={error.retryable}>
          {error.message}
        </PageErrorState>
      </StandardContainer>
    )
  }

  if (!productCollectionData) {
    notFound()
  }

  const totalPages = Math.ceil(productCollectionData.total / ITEMS_PER_PAGE)
  const sorts = productCollectionData.sorts ?? offeredSorts('category')
  // The sort the BFF listed by: the URL's when the category offers it, else the default
  const currentSort = offeredSort('category', sorts, sort)
  const pageTitle = productCollectionData.categoryName ?? slug
  const tCommon = await getTranslations('common')
  const breadcrumbJsonLd = buildBreadcrumbJsonLd({
    crumbs: productCollectionData.breadcrumb,
    baseUrl: tryGetSiteBaseUrl(),
    localePrefix: locale,
    homeLabel: tCommon('homepage'),
  })

  return (
    <StandardContainer className='py-4'>
      {breadcrumbJsonLd && <JsonLd data={breadcrumbJsonLd} />}
      <Breadcrumbs
        crumbs={productCollectionData.breadcrumb}
        className='pb-4'
      />
      <h1 className='sr-only'>{pageTitle}</h1>
      <ProductCollectionContent
        products={productCollectionData.productList}
        facets={productCollectionData.facets}
        priceRange={productCollectionData.priceRange}
        categoryTree={productCollectionData.categoryTree}
        currentCategoryId={productCollectionData.currentCategoryId}
        sorts={sorts}
        currentSort={currentSort}
        currentFilters={filters}
        currentPage={page}
        totalPages={totalPages}
        saleOnly={saleOnly}
        currentPriceMin={priceMin}
        currentPriceMax={priceMax}
        locale={locale}
      />
    </StandardContainer>
  )
}
