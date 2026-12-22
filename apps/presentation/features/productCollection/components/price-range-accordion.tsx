'use client'

import { useId } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Slider } from '@/components/ui/range-slider'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { usePriceRange } from '../hooks/use-price-range'
import {
  currencyFractionDigits,
  currencySymbol,
  formatPriceInput,
  formatRangePrice,
  parsePriceInput,
  storeCurrency,
} from '../lib/price-utils'

interface PriceRangeAccordionProps {
  priceRange: PriceRange
  currentPriceMin?: number
  currentPriceMax?: number
  onPriceRangeApply: (
    localMin: number,
    localMax: number,
    rangeMin: number,
    rangeMax: number
  ) => void
}

export function PriceRangeAccordion({
  priceRange,
  currentPriceMin,
  currentPriceMax,
  onPriceRangeApply,
}: PriceRangeAccordionProps) {
  const t = useTranslations('productCollection')
  const locale = useLocale()
  const currency = storeCurrency(locale)
  const digits = currencyFractionDigits(currency)
  const symbol = currencySymbol(currency, locale)
  const minId = useId()
  const maxId = useId()
  const {
    minPrice,
    maxPrice,
    localPriceMin,
    localPriceMax,
    setLocalPriceMin,
    setLocalPriceMax,
    applyPriceRange,
  } = usePriceRange(
    priceRange,
    currentPriceMin,
    currentPriceMax,
    onPriceRangeApply
  )

  return (
    <AccordionItem value='price'>
      <AccordionTrigger
        className='py-4 text-sm text-gray-950 normal-case'
        withArrow
      >
        <span>
          <span
            className={
              currentPriceMin !== undefined || currentPriceMax !== undefined
                ? 'font-bold'
                : 'font-normal'
            }
          >
            {t('filters.priceRange' as Parameters<typeof t>[0])}
          </span>
          {(currentPriceMin !== undefined || currentPriceMax !== undefined) && (
            <span className='font-normal text-gray-700'>
              : {formatRangePrice(localPriceMin, currency, locale)} —{' '}
              {formatRangePrice(localPriceMax, currency, locale)}
            </span>
          )}
        </span>
      </AccordionTrigger>
      <AccordionContent className='pt-2 pb-4'>
        <div className='mb-4 px-1'>
          <Slider
            min={minPrice}
            max={maxPrice}
            step={10 ** digits}
            value={[localPriceMin, localPriceMax]}
            onValueChange={([min, max]) => {
              setLocalPriceMin(min)
              setLocalPriceMax(max)
            }}
            onValueCommit={applyPriceRange}
          />
        </div>
        <div className='flex items-center gap-3'>
          <div className='flex-1'>
            <label
              htmlFor={minId}
              className='mb-1 block text-xs text-gray-500'
            >
              {t('filters.priceMin' as Parameters<typeof t>[0])}
              <span className='sr-only'> ({currency})</span>
            </label>
            <div className='flex items-center rounded border border-gray-300 focus-within:border-gray-500'>
              <span
                aria-hidden
                className='pl-3 text-sm text-gray-500'
              >
                {symbol}
              </span>
              <input
                id={minId}
                type='number'
                value={formatPriceInput(localPriceMin, currency)}
                onChange={(e) => {
                  const cents = parsePriceInput(e.target.value, currency)
                  setLocalPriceMin(
                    Math.max(minPrice, Math.min(cents, localPriceMax))
                  )
                }}
                onBlur={applyPriceRange}
                onKeyDown={(e) => e.key === 'Enter' && applyPriceRange()}
                className='w-full min-w-0 py-2 pr-3 pl-1 text-sm focus:outline-none'
                min={formatPriceInput(minPrice, currency)}
                max={formatPriceInput(maxPrice, currency)}
                step={10 ** -digits}
              />
            </div>
          </div>
          <div className='mt-5 text-gray-400'>—</div>
          <div className='flex-1'>
            <label
              htmlFor={maxId}
              className='mb-1 block text-xs text-gray-500'
            >
              {t('filters.priceMax' as Parameters<typeof t>[0])}
              <span className='sr-only'> ({currency})</span>
            </label>
            <div className='flex items-center rounded border border-gray-300 focus-within:border-gray-500'>
              <span
                aria-hidden
                className='pl-3 text-sm text-gray-500'
              >
                {symbol}
              </span>
              <input
                id={maxId}
                type='number'
                value={formatPriceInput(localPriceMax, currency)}
                onChange={(e) => {
                  const cents = parsePriceInput(e.target.value, currency)
                  setLocalPriceMax(
                    Math.min(maxPrice, Math.max(cents, localPriceMin))
                  )
                }}
                onBlur={applyPriceRange}
                onKeyDown={(e) => e.key === 'Enter' && applyPriceRange()}
                className='w-full min-w-0 py-2 pr-3 pl-1 text-sm focus:outline-none'
                min={formatPriceInput(minPrice, currency)}
                max={formatPriceInput(maxPrice, currency)}
                step={10 ** -digits}
              />
            </div>
          </div>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}
