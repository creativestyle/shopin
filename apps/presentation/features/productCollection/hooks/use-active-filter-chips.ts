'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { Facet } from '@core/contracts/product-collection/facet'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import {
  SEARCH_PARAM_FILTERS,
  SEARCH_PARAM_SALE_ONLY,
  SEARCH_PARAM_PRICE_MIN,
} from '@config/constants'
import { parseFilters } from './use-filter-params'
import { useListingNavigation } from '../listing-navigation'
import { formatPriceWithPrefix } from '@/lib/price-formatter'
import { rangeMoney } from '../lib/price-utils'

export interface ActiveFilterChip {
  id: string
  label: string
  filterKey: string
  filterValue?: string
}

interface UseActiveFilterChipsParams {
  facets?: Facet[]
  saleOnly?: boolean
  currentPriceMin?: number
  currentPriceMax?: number
  /** The listing's price range, whose money the price chip shows */
  priceRange?: PriceRange
}

export function useActiveFilterChips({
  facets,
  saleOnly,
  currentPriceMin,
  currentPriceMax,
  priceRange,
}: UseActiveFilterChipsParams): ActiveFilterChip[] {
  const { query } = useListingNavigation()
  const t = useTranslations('productCollection')
  const locale = useLocale()

  const chips: ActiveFilterChip[] = []

  const parsed = parseFilters(
    new URLSearchParams(query).get(SEARCH_PARAM_FILTERS)
  )
  if (parsed) {
    for (const [attr, values] of Object.entries(parsed)) {
      const facet = facets?.find((f) => f.name === attr)
      const facetLabel = facet?.label ?? attr
      for (const value of values) {
        const termLabel =
          facet?.terms.find((t) => t.term === value)?.label ?? value
        chips.push({
          id: `${attr}:${value}`,
          label: `${facetLabel}: ${termLabel}`,
          filterKey: attr,
          filterValue: value,
        })
      }
    }
  }

  if (saleOnly) {
    chips.push({
      id: SEARCH_PARAM_SALE_ONLY,
      label: t('filters.saleOnly' as Parameters<typeof t>[0]),
      filterKey: SEARCH_PARAM_SALE_ONLY,
    })
  }

  if (currentPriceMin !== undefined || currentPriceMax !== undefined) {
    const money = rangeMoney(priceRange, locale)
    const min =
      currentPriceMin !== undefined
        ? formatPriceWithPrefix(currentPriceMin, locale, money)
        : ''
    const max =
      currentPriceMax !== undefined
        ? formatPriceWithPrefix(currentPriceMax, locale, money)
        : ''
    const rangeText = min && max ? `${min} — ${max}` : min || max
    chips.push({
      id: 'price',
      label: `${t('filters.priceRange' as Parameters<typeof t>[0])}: ${rangeText}`,
      filterKey: SEARCH_PARAM_PRICE_MIN,
    })
  }

  return chips
}
