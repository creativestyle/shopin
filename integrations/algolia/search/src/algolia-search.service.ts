import {
  ITEMS_PER_PAGE,
  MIN_PAGE,
  DEFAULT_SUGGESTION_LIMIT,
} from '@config/constants'
import { markDegraded } from '@core/integration-kit'
import type {
  SearchProvider,
  SearchProductsOptions,
  SearchProductsResult,
} from '@core/contracts/product-search/search-provider'
import { SUGGESTION_FETCH_SIZE } from '@core/contracts/product-search/search-provider'
import { extractQuerySuggestions } from '@core/contracts/product-search/suggestion-utils'
import type { AlgoliaClient } from './create-algolia-client'
import type { SearchResponse } from './create-algolia-client'
import {
  type AlgoliaProductHit,
  mapAlgoliaHitToProduct,
} from './mappers/algolia-hit-to-product'
import {
  type AttributeMetadata,
  mapAlgoliaFacets,
  mergeAlgoliaFacets,
} from './mappers/algolia-facets'
import {
  algoliaPriceMoney,
  mapAlgoliaPriceRange,
} from './mappers/algolia-price-range'
import {
  type AlgoliaFieldNames,
  buildAlgoliaFieldNames,
  buildFacetAttributeNames,
  buildAlgoliaFacetFilters,
  buildAlgoliaNumericFilters,
  resolveAlgoliaSortIndex,
} from './mappers/algolia-query-utils'
import { buildAlgoliaAssortmentFilter } from './mappers/algolia-assortment'

/** Algolia pages only the first `paginationLimitedTo` hits: its default, which the index sync leaves as it is */
const PAGINATION_LIMITED_TO = 1_000

const METADATA_CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

/** Algolia's 400 naming a keyword field the index does not search (synced before it had them). */
const isKeywordsNotSearchable = (error: unknown) =>
  (error as { status?: number } | null)?.status === 400 &&
  /\bsearchKeywords_\w+/.test((error as Error).message)

export class AlgoliaSearchService implements SearchProvider {
  private attributeMetadataCache: AttributeMetadata[] | null = null
  private attributeMetadataCachedAt = 0
  /** The cached metadata is empty because the read failed: every search it serves answers with less. */
  private attributeMetadataFailed = false
  private keywordsRefusedAt = 0

  constructor(
    private readonly client: AlgoliaClient,
    private readonly indexName: string
  ) {}

  private async getAttributeMetadata(): Promise<AttributeMetadata[]> {
    if (
      this.attributeMetadataCache &&
      Date.now() - this.attributeMetadataCachedAt < METADATA_CACHE_TTL_MS
    ) {
      return this.attributeMetadataCache
    }

    try {
      const settings = await this.client.getSettings({
        indexName: this.indexName,
      })
      const userData = settings.userData as
        | { filterableAttributes?: AttributeMetadata[] }
        | undefined
      this.attributeMetadataCache = userData?.filterableAttributes ?? []
      this.attributeMetadataFailed = false
    } catch (error) {
      // getSettings requires the `settings` ACL which search-only API keys
      // do not have. Fall back to empty metadata — search still works, but
      // facet labels won't be enriched with display names.
      this.attributeMetadataFailed =
        (error as { status?: unknown }).status !== 403
      this.attributeMetadataCache = []
    }
    this.attributeMetadataCachedAt = Date.now()
    return this.attributeMetadataCache
  }

  async getSuggestions(
    query: string,
    language: string,
    limit: number = DEFAULT_SUGGESTION_LIMIT
  ): Promise<string[]> {
    const { nameAttr } = buildAlgoliaFieldNames(language)

    const response: SearchResponse<AlgoliaProductHit> =
      await this.client.searchSingleIndex({
        indexName: this.indexName,
        searchParams: {
          query,
          hitsPerPage: SUGGESTION_FETCH_SIZE,
          attributesToRetrieve: [nameAttr],
          attributesToHighlight: [],
          restrictSearchableAttributes: [nameAttr],
          typoTolerance: false,
          facetFilters: [buildAlgoliaAssortmentFilter(language)],
        },
      })

    const names = response.hits
      .map((hit) => hit[nameAttr])
      .filter((name): name is string => typeof name === 'string')

    return extractQuerySuggestions(names, query, limit)
  }

  async searchProducts(
    options: SearchProductsOptions
  ): Promise<SearchProductsResult> {
    try {
      return await this.searchIndex(options)
    } catch (error) {
      if (!isKeywordsNotSearchable(error)) {
        throw error
      }
      this.keywordsRefusedAt = Date.now()
      return this.searchIndex(options)
    }
  }

  /** The names and, unless the index refused them lately, the search keywords of the language. */
  private searchableAttributes({
    nameAttr,
    keywordsAttr,
  }: AlgoliaFieldNames): string[] {
    return Date.now() - this.keywordsRefusedAt < METADATA_CACHE_TTL_MS
      ? [nameAttr]
      : [nameAttr, keywordsAttr]
  }

  private async searchIndex({
    query,
    language,
    limit = ITEMS_PER_PAGE,
    page = MIN_PAGE,
    filters,
    priceMin,
    priceMax,
    sort,
    saleOnly,
  }: SearchProductsOptions): Promise<SearchProductsResult> {
    const fieldNames = buildAlgoliaFieldNames(language)
    const { langKey, priceField, discountedPriceField } = fieldNames
    const searchAttrs = this.searchableAttributes(fieldNames)

    const sortIndexName = resolveAlgoliaSortIndex(
      this.indexName,
      sort,
      language
    )

    const attributeMetadata = await this.getAttributeMetadata()
    if (this.attributeMetadataFailed) {
      markDegraded()
    }
    const facetAttrNames = buildFacetAttributeNames(attributeMetadata, langKey)

    const facetFilters = buildAlgoliaFacetFilters(
      filters,
      attributeMetadata,
      langKey
    )
    const numericFilters = buildAlgoliaNumericFilters(
      priceField,
      discountedPriceField,
      priceMin,
      priceMax,
      saleOnly
    )

    const hasActiveFilters =
      facetFilters.length > 0 || numericFilters.length > 0
    // Every query keeps to the language's store assortment
    const storeFilters = [buildAlgoliaAssortmentFilter(language)]

    const mainQuery = this.client.searchSingleIndex<AlgoliaProductHit>({
      indexName: sortIndexName,
      searchParams: {
        query,
        hitsPerPage: limit,
        // 0-indexed; Algolia refuses a page that starts past the window, so a later one is sent as the last with hits
        page: Math.min(page, Math.ceil(PAGINATION_LIMITED_TO / limit)) - 1,
        restrictSearchableAttributes: searchAttrs,
        typoTolerance: false,
        facets: facetAttrNames,
        facetFilters: [...storeFilters, ...facetFilters],
        ...(numericFilters.length > 0 && { numericFilters }),
      },
    })

    const unfilteredQuery = hasActiveFilters
      ? this.client.searchSingleIndex<AlgoliaProductHit>({
          indexName: this.indexName,
          searchParams: {
            query,
            hitsPerPage: 0,
            restrictSearchableAttributes: searchAttrs,
            typoTolerance: false,
            facets: facetAttrNames,
            facetFilters: storeFilters,
          },
        })
      : Promise.resolve(null)

    const [response, unfiltered, priceStats] = await Promise.all([
      mainQuery,
      unfilteredQuery,
      this.getPriceStats(
        query,
        searchAttrs,
        priceField,
        [...storeFilters, ...facetFilters],
        numericFilters
      ),
    ])
    const priceRange = mapAlgoliaPriceRange(
      priceStats,
      priceField,
      algoliaPriceMoney(response.hits, language)
    )

    const allFacets =
      hasActiveFilters && unfiltered
        ? mergeAlgoliaFacets(unfiltered.facets, response.facets)
        : response.facets

    const products = response.hits.map((hit) =>
      mapAlgoliaHitToProduct(hit, language)
    )
    const facets = mapAlgoliaFacets(allFacets, attributeMetadata, language)

    return {
      products,
      facets,
      priceRange,
      total: response.nbHits ?? 0,
      maxPageableResults: PAGINATION_LIMITED_TO,
    }
  }

  private async getPriceStats(
    query: string,
    searchAttrs: string[],
    priceField: string,
    facetFilters: string[][],
    numericFilters: string[]
  ): Promise<SearchResponse<AlgoliaProductHit>> {
    const priceNumericFilters = numericFilters.filter(
      (f) => !f.includes(priceField)
    )

    return this.client.searchSingleIndex<AlgoliaProductHit>({
      indexName: this.indexName,
      searchParams: {
        query,
        hitsPerPage: 0,
        restrictSearchableAttributes: searchAttrs,
        typoTolerance: false,
        facets: [priceField],
        ...(facetFilters.length > 0 && { facetFilters }),
        ...(priceNumericFilters.length > 0 && {
          numericFilters: priceNumericFilters,
        }),
      },
    })
  }
}
