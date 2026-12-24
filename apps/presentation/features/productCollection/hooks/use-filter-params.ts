'use client'

import { useMemo } from 'react'
import {
  SEARCH_PARAM_SORT,
  SEARCH_PARAM_FILTERS,
  SEARCH_PARAM_SALE_ONLY,
  SEARCH_PARAM_PRICE_MIN,
  SEARCH_PARAM_PRICE_MAX,
  defaultSort,
  type Listing,
} from '@config/constants'
import { sortSchema } from '@core/contracts/product-collection/product-collection-page'
import { useListingNavigation } from '../listing-navigation'

export function parseFilters(
  raw: string | null | undefined
): Record<string, string[]> | undefined {
  if (!raw) {
    return undefined
  }
  try {
    return JSON.parse(raw) as Record<string, string[]>
  } catch {
    return undefined
  }
}

function parseOptionalNumber(
  raw: string | null | undefined
): number | undefined {
  if (!raw) {
    return undefined
  }
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

/** Read the filter state the shopper last asked for: the URL's, or the pending one while its page loads. */
export function useFilterState(listing: Listing) {
  const { query } = useListingNavigation()
  const searchParams = useMemo(() => new URLSearchParams(query), [query])

  // An old or unknown value shows the default the BFF lists by
  const currentSort = sortSchema(listing).parse(
    searchParams?.get(SEARCH_PARAM_SORT) ?? undefined
  )
  const saleOnly = searchParams?.get(SEARCH_PARAM_SALE_ONLY) === 'true'
  const priceMin = parseOptionalNumber(
    searchParams?.get(SEARCH_PARAM_PRICE_MIN)
  )
  const priceMax = parseOptionalNumber(
    searchParams?.get(SEARCH_PARAM_PRICE_MAX)
  )
  const currentFilters = useMemo(
    () => parseFilters(searchParams?.get(SEARCH_PARAM_FILTERS)),
    [searchParams]
  )

  return { currentSort, saleOnly, priceMin, priceMax, currentFilters }
}

/** Write filter state into the URL, from the query the shopper last asked for. */
export function useFilterParams(listing: Listing) {
  const { refine } = useListingNavigation()

  const handleSortChange = (newSort: string) => {
    refine((params) => {
      if (newSort === defaultSort(listing)) {
        params.delete(SEARCH_PARAM_SORT)
      } else {
        params.set(SEARCH_PARAM_SORT, newSort)
      }
    })
  }

  const handleFilterToggle = (facetName: string, value: string) => {
    refine((params) => {
      const filters: Record<string, string[]> =
        parseFilters(params.get(SEARCH_PARAM_FILTERS)) ?? {}

      const currentValues = filters[facetName] || []
      if (currentValues.includes(value)) {
        const newValues = currentValues.filter((v) => v !== value)
        if (newValues.length === 0) {
          delete filters[facetName]
        } else {
          filters[facetName] = newValues
        }
      } else {
        filters[facetName] = [...currentValues, value]
      }

      if (Object.keys(filters).length === 0) {
        params.delete(SEARCH_PARAM_FILTERS)
      } else {
        params.set(SEARCH_PARAM_FILTERS, JSON.stringify(filters))
      }
    })
  }

  const handleSaleOnlyToggle = (checked: boolean) => {
    refine((params) => {
      if (checked) {
        params.set(SEARCH_PARAM_SALE_ONLY, 'true')
      } else {
        params.delete(SEARCH_PARAM_SALE_ONLY)
      }
    })
  }

  const applyPriceRange = (
    localMin: number,
    localMax: number,
    rangeMin: number,
    rangeMax: number
  ) => {
    refine((params) => {
      if (localMin > rangeMin) {
        params.set(SEARCH_PARAM_PRICE_MIN, localMin.toString())
      } else {
        params.delete(SEARCH_PARAM_PRICE_MIN)
      }

      if (localMax < rangeMax) {
        params.set(SEARCH_PARAM_PRICE_MAX, localMax.toString())
      } else {
        params.delete(SEARCH_PARAM_PRICE_MAX)
      }
    })
  }

  return {
    handleSortChange,
    handleFilterToggle,
    handleSaleOnlyToggle,
    applyPriceRange,
  }
}
