'use client'

import { useId } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Slider } from '@/components/ui/range-slider'
import { formatPriceWithPrefix } from '@/lib/price-formatter'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { usePriceRange } from '../hooks/use-price-range'
import {
  currencySymbol,
  formatPriceInput,
  rangeMoney,
  sliderBounds,
  sliderStep,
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
  const money = rangeMoney(priceRange, locale)
  const { currency, fractionDigits } = money
  const symbol = currencySymbol(currency, locale)
  const minId = useId()
  const maxId = useId()
  const {
    minPrice,
    maxPrice,
    localPriceMin,
    localPriceMax,
    slide,
    commitSlide,
    typed,
    setTyped,
    commitTyped,
  } = usePriceRange(
    priceRange,
    currentPriceMin,
    currentPriceMax,
    onPriceRangeApply
  )
  const step = sliderStep(minPrice, maxPrice)
  const [sliderMin, sliderMax] = sliderBounds(minPrice, maxPrice, step)
  const minLabel = t('filters.priceMin' as Parameters<typeof t>[0])
  const maxLabel = t('filters.priceMax' as Parameters<typeof t>[0])
  const inputProps = {
    currency,
    symbol,
    min: formatPriceInput(minPrice, fractionDigits),
    max: formatPriceInput(maxPrice, fractionDigits),
    step: 10 ** -fractionDigits,
  }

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
              : {formatPriceWithPrefix(localPriceMin, locale, money)} —{' '}
              {formatPriceWithPrefix(localPriceMax, locale, money)}
            </span>
          )}
        </span>
      </AccordionTrigger>
      <AccordionContent className='pt-2 pb-4'>
        <div className='mb-4 px-1'>
          <Slider
            min={sliderMin}
            max={sliderMax}
            step={step}
            value={[localPriceMin, localPriceMax]}
            thumbLabels={[
              t('filters.priceMinHandle' as Parameters<typeof t>[0]),
              t('filters.priceMaxHandle' as Parameters<typeof t>[0]),
            ]}
            formatValueText={(value) =>
              formatPriceWithPrefix(value, locale, money)
            }
            onValueChange={slide}
            onValueCommit={commitSlide}
          />
        </div>
        <div className='flex items-center gap-3 px-1'>
          <PriceInput
            id={minId}
            label={minLabel}
            value={typed.min ?? formatPriceInput(localPriceMin, fractionDigits)}
            onType={(text) => setTyped('min', text)}
            onCommit={() => commitTyped('min')}
            {...inputProps}
          />
          <div className='mt-5 text-gray-400'>—</div>
          <PriceInput
            id={maxId}
            label={maxLabel}
            value={typed.max ?? formatPriceInput(localPriceMax, fractionDigits)}
            onType={(text) => setTyped('max', text)}
            onCommit={() => commitTyped('max')}
            {...inputProps}
          />
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}

interface PriceInputProps {
  id: string
  label: string
  currency: string
  symbol: string
  value: string
  onType: (text: string) => void
  onCommit: () => void
  min: string
  max: string
  step: number
}

/** An amount input named by its label and the currency; what is typed is read on blur or Enter */
function PriceInput({
  id,
  label,
  currency,
  symbol,
  value,
  onType,
  onCommit,
  min,
  max,
  step,
}: PriceInputProps) {
  return (
    <div className='flex-1'>
      <label
        htmlFor={id}
        className='mb-1 block text-xs text-gray-500'
      >
        {label}
        <span className='sr-only'> ({currency})</span>
      </label>
      <div className='flex items-center rounded border border-gray-300 focus-within:ring-2 focus-within:ring-gray-950 focus-within:ring-offset-2'>
        <span
          aria-hidden
          className='pl-3 text-sm text-gray-500'
        >
          {symbol}
        </span>
        <input
          id={id}
          type='number'
          value={value}
          onChange={(e) => onType(e.target.value)}
          onBlur={onCommit}
          onKeyDown={(e) => e.key === 'Enter' && onCommit()}
          className='w-full min-w-0 py-2 pr-3 pl-1 text-sm focus:outline-hidden'
          min={min}
          max={max}
          step={step}
        />
      </div>
    </div>
  )
}
