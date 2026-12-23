// TODO: The most accessible solution here would be to use radio inputs
'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { ColorOptionItemResponse } from '@core/contracts/product/option-item'
import type {
  SelectorComponentProps,
  SelectorOption,
} from './selector-registry'
import { getSelectorLayoutClass } from './selector-utils'

export type ColorOption = SelectorOption & ColorOptionItemResponse

export interface ColorSelectorProps extends Omit<
  SelectorComponentProps,
  'layout'
> {
  options: ColorOption[]
}

export const ColorSelector: React.FC<ColorSelectorProps> = ({
  options,
  value,
  onChange,
  className,
}) => {
  const t = useTranslations('product')
  return (
    <div className={cn(getSelectorLayoutClass('inline'), className)}>
      {options.map((opt) => {
        const isSelected = value === opt.label
        const name = opt.outOfStock
          ? t('optionOutOfStock', { value: opt.label })
          : opt.label
        return (
          <button
            key={opt.label}
            type='button'
            disabled={opt.disabled}
            onClick={() => onChange?.(opt.label)}
            className={cn(
              // Inset, so it never reads as the selected swatch's ring
              'relative size-7 cursor-pointer rounded-full border transition-all outline-none focus-visible:focus-ring-inset',
              isSelected
                ? 'border-transparent ring-2 ring-gray-700 ring-offset-2'
                : 'border-gray-300 hover:scale-105 hover:border-gray-950 hover:shadow-sm',
              {
                'cursor-not-allowed opacity-40': opt.disabled,
              }
            )}
            aria-pressed={isSelected}
            aria-label={name}
            title={name}
            style={{ backgroundColor: opt.swatch }}
          >
            {opt.outOfStock && (
              <span
                aria-hidden
                // Dark with a white edge, so it shows on any swatch or image
                className='pointer-events-none absolute top-1/2 left-0 z-10 h-0.5 w-full -rotate-45 bg-gray-950 ring-1 ring-white'
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
