'use client'

import { useEffect, useRef } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import CloseIcon from '@/public/icons/close.svg'
import type { Facet } from '@core/contracts/product-collection/facet'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import {
  SEARCH_PARAM_PAGE,
  SEARCH_PARAM_FILTERS,
  SEARCH_PARAM_SALE_ONLY,
  SEARCH_PARAM_PRICE_MIN,
  SEARCH_PARAM_PRICE_MAX,
} from '@config/constants'
import {
  useActiveFilterChips,
  type ActiveFilterChip,
} from '../hooks/use-active-filter-chips'
import { parseFilters } from '../parse-search-params'
import { LISTING_HEADING_ID } from '../listing-heading'
import { focusFellToPage } from '@/lib/focus'

interface ActiveFiltersProps {
  facets?: Facet[]
  saleOnly?: boolean
  currentPriceMin?: number
  currentPriceMax?: number
  priceRange?: PriceRange
}

export function ActiveFilters({
  facets,
  saleOnly,
  currentPriceMin,
  currentPriceMax,
  priceRange,
}: ActiveFiltersProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const t = useTranslations('productCollection')

  const chips = useActiveFilterChips({
    facets,
    saleOnly,
    currentPriceMin,
    currentPriceMax,
    priceRange,
  })
  const chipIds = chips.map((chip) => chip.id)
  const chipButtons = useRef(new Map<string, HTMLButtonElement>())
  const pendingFocus = useRef<{ removed: string[]; next?: string } | null>(null)

  // Waits for the removed chips to leave, then focuses a chip that stays or the heading without scrolling
  useEffect(() => {
    const pending = pendingFocus.current
    if (!pending || pending.removed.some((id) => chipIds.includes(id))) {
      return
    }
    pendingFocus.current = null
    if (!focusFellToPage()) {
      return
    }
    const nextChip = pending.next
      ? chipButtons.current.get(pending.next)
      : undefined
    const target = nextChip ?? document.getElementById(LISTING_HEADING_ID)
    target?.focus({ preventScroll: true })
  }, [chipIds])

  const updateParams = (updater: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    updater(params)
    params.delete(SEARCH_PARAM_PAGE)
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }

  const directParamKeys = new Set<string>([
    SEARCH_PARAM_SALE_ONLY,
    SEARCH_PARAM_PRICE_MIN,
    SEARCH_PARAM_PRICE_MAX,
  ])

  const handleRemoveChip = (chip: ActiveFilterChip) => {
    const index = chipIds.indexOf(chip.id)
    pendingFocus.current = {
      removed: [chip.id],
      next: chipIds[index + 1] ?? chipIds[index - 1],
    }
    updateParams((params) => {
      if (directParamKeys.has(chip.filterKey)) {
        params.delete(chip.filterKey)
        if (
          chip.filterKey === SEARCH_PARAM_PRICE_MIN ||
          chip.filterKey === SEARCH_PARAM_PRICE_MAX
        ) {
          params.delete(SEARCH_PARAM_PRICE_MIN)
          params.delete(SEARCH_PARAM_PRICE_MAX)
        }
      } else {
        const parsed = parseFilters(params.getAll(SEARCH_PARAM_FILTERS))
        if (!parsed) {
          return
        }
        const remaining = (parsed[chip.filterKey] ?? []).filter(
          (v) => v !== chip.filterValue
        )
        if (remaining.length === 0) {
          delete parsed[chip.filterKey]
        } else {
          parsed[chip.filterKey] = remaining
        }
        if (Object.keys(parsed).length === 0) {
          params.delete(SEARCH_PARAM_FILTERS)
        } else {
          params.set(SEARCH_PARAM_FILTERS, JSON.stringify(parsed))
        }
      }
    })
  }

  if (chips.length === 0) {
    return null
  }

  const handleClearAll = () => {
    pendingFocus.current = { removed: chipIds }
    updateParams((params) => {
      for (const key of [
        SEARCH_PARAM_FILTERS,
        SEARCH_PARAM_SALE_ONLY,
        SEARCH_PARAM_PRICE_MIN,
        SEARCH_PARAM_PRICE_MAX,
      ]) {
        params.delete(key)
      }
    })
  }

  return (
    <div className='mb-4 flex flex-wrap items-center gap-2 text-sm md:gap-x-6 md:gap-y-2'>
      <span className='shrink-0'>
        {t('filters.appliedFilters' as Parameters<typeof t>[0])}:
      </span>

      <div className='contents md:flex md:flex-wrap md:items-center md:gap-2'>
        {chips.map((chip) => (
          <button
            key={chip.id}
            ref={(button) => {
              if (button) {
                chipButtons.current.set(chip.id, button)
              } else {
                chipButtons.current.delete(chip.id)
              }
            }}
            type='button'
            onClick={() => handleRemoveChip(chip)}
            aria-label={t('filters.removeChipAria', { name: chip.label })}
            className='flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-gray-100 px-3 py-0.5 text-sm'
          >
            {chip.label}
            <CloseIcon
              className='h-5 w-5'
              aria-hidden='true'
            />
          </button>
        ))}
      </div>

      <button
        className='shrink-0 cursor-pointer text-sm underline'
        type='button'
        onClick={handleClearAll}
        aria-label={t('filters.clearAll')}
      >
        {t('filters.clearAll')}
      </button>
    </div>
  )
}
