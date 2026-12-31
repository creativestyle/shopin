import { Injectable, Inject, NotFoundException, Scope } from '@nestjs/common'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductCollectionResponse } from '@core/contracts/product-collection/product-collection'
import type { Filters } from '@core/contracts/product-collection/product-collection-page'
import {
  ITEMS_PER_PAGE,
  MIN_PAGE,
  SORT_OPTIONS,
  defaultSort,
  type SortOption,
} from '@config/constants'
import type { Category, LocalizedString } from '@commercetools/platform-sdk'
import { getLocalizedString } from '../helpers/get-localized-string'
import {
  buildQueryFilters,
  buildPostFilters,
  buildFacets,
  buildSortExpressions,
  buildAttributeFilters,
} from '../helpers/product-collection-filters'
import { CommercetoolsStores } from '../config/stores'
import { assortmentFilter } from '../helpers/assortment'
import { executeFacetedSearch } from '../helpers/faceted-search'
import { mapCategoryTree } from '../mappers/product-collection'
import { buildCategoryBreadcrumb } from '../mappers/category-breadcrumb'
import { mapMetaSeo } from '../mappers/seo'
import { FilterableAttributesCacheService } from './filterable-attributes-cache.service'

@Injectable({ scope: Scope.REQUEST })
export class ProductCollectionService {
  constructor(
    @Inject(COMMERCETOOLS_CLIENT) private readonly client: Client,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly filterableAttributesCache: FilterableAttributesCacheService,
    private readonly stores: CommercetoolsStores
  ) {}

  private async resolveCategory(
    slug: string,
    language: string
  ): Promise<{
    category: Category
    categoryId: string
    categoryTree: ReturnType<typeof mapCategoryTree>
    allCategories: Category[]
    slugByLocale: Record<string, string>
  }> {
    const categoryResponse = await this.client
      .categories()
      .get({
        queryArgs: {
          withTotal: false,
          where: `slug(${language}="${slug}")`,
          limit: 1,
        },
      })
      .execute()

    const category = categoryResponse.body.results[0]
    if (!category) {
      throw new NotFoundException(`Category not found for slug: ${slug}`)
    }

    const rootCategoryId = category.ancestors?.[0]?.id || category.id

    const allCategoriesResponse = await this.client
      .categories()
      .get({
        queryArgs: {
          where: `ancestors(id="${rootCategoryId}") or id="${rootCategoryId}"`,
          limit: 500,
        },
      })
      .execute()

    const categoryTree = mapCategoryTree(
      allCategoriesResponse.body.results,
      undefined,
      language
    )

    const categorySlugMap = (category.slug ?? {}) as LocalizedString
    const slugByLocale = Object.fromEntries(
      Object.entries(categorySlugMap).filter(
        ([, value]) => typeof value === 'string' && value.length > 0
      )
    ) as Record<string, string>

    return {
      category,
      categoryId: category.id,
      categoryTree,
      allCategories: allCategoriesResponse.body.results,
      slugByLocale,
    }
  }

  async getProductCollection(
    productCollectionSlug: string,
    page: number = MIN_PAGE,
    limit: number = ITEMS_PER_PAGE,
    sort: SortOption = defaultSort('category'),
    filters?: Filters,
    saleOnly: boolean = false,
    priceMin?: number,
    priceMax?: number
  ): Promise<ProductCollectionResponse> {
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const offset = (page - 1) * limit
    const [
      prices,
      assortment,
      filterableAttributes,
      bestSelling,
      { category, categoryId, categoryTree, allCategories, slugByLocale },
    ] = await Promise.all([
      this.stores.priceSelection(currentLanguage),
      this.stores.assortment(currentLanguage).then(assortmentFilter),
      this.filterableAttributesCache.getFilterableAttributes(),
      // Once a product type has the count's attribute, which the sales count adds (README, "Best-selling sort")
      this.filterableAttributesCache.hasSalesCounts(),
      this.resolveCategory(productCollectionSlug, currentLanguage),
    ])

    const queryFilters = buildQueryFilters(categoryId, prices, saleOnly)
    const attributeFilters = buildAttributeFilters(
      filters,
      currentLanguage,
      filterableAttributes
    )
    const postFilters = buildPostFilters(
      filters,
      currentLanguage,
      filterableAttributes,
      prices,
      priceMin,
      priceMax
    )
    const sortExpressions = buildSortExpressions(
      sort === SORT_OPTIONS.BEST_SELLING && !bestSelling
        ? defaultSort('category')
        : sort,
      currentLanguage,
      prices
    )
    const facets = buildFacets(currentLanguage, filterableAttributes, prices)

    const baseQuery =
      queryFilters.length === 1 ? queryFilters[0] : { and: queryFilters }

    const hasActiveFilters =
      attributeFilters.length > 0 ||
      priceMin !== undefined ||
      priceMax !== undefined ||
      saleOnly
    const countQueryFilters = [...queryFilters, ...attributeFilters]
    const countQuery =
      countQueryFilters.length === 1
        ? countQueryFilters[0]
        : { and: countQueryFilters }

    const {
      products,
      facets: mappedFacets,
      priceRange,
      total,
    } = await executeFacetedSearch({
      client: this.client,
      baseQuery,
      countQuery,
      hasActiveFilters,
      postFilters,
      facets,
      sortExpressions,
      language: currentLanguage,
      prices,
      storeKey: this.stores.storeKey(currentLanguage),
      limit,
      offset,
      filterableAttributes,
      assortment,
    })

    const breadcrumb = buildCategoryBreadcrumb(
      allCategories,
      category,
      currentLanguage
    )

    return {
      productList: products,
      breadcrumb,
      total,
      facets: mappedFacets,
      priceRange,
      categoryTree,
      currentCategoryId: categoryId,
      categoryName:
        getLocalizedString(category.name as LocalizedString, currentLanguage) ||
        undefined,
      slugByLocale,
      seo: mapMetaSeo(category, currentLanguage),
      bestSelling,
    }
  }
}
