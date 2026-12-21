// TODO: The most accessible solution here would be to use radio inputs
'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { imageProps } from '@/lib/image-loader'
import type { ImageOptionItemResponse } from '@core/contracts/product/option-item'
import type {
  SelectorComponentProps,
  SelectorOption,
} from './selector-registry'
import { getSelectorLayoutClass } from './selector-utils'

export type ThumbnailOption = SelectorOption & ImageOptionItemResponse

export interface ThumbnailSelectorProps extends SelectorComponentProps {
  options: ThumbnailOption[]
}

export const ThumbnailSelector: React.FC<ThumbnailSelectorProps> = ({
  options,
  value,
  onChange,
  className,
  layout = 'inline',
}) => {
  const t = useTranslations('product')
  return (
    <div className={cn(getSelectorLayoutClass(layout, false), className)}>
      {options.map((opt) => {
        const selected = opt.label === value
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
              'relative lord-of-the-focus-ring rounded border p-0.5 transition-all',
              selected
                ? 'border-1 border-gray-950'
                : 'cursor-pointer border-transparent hover:border-gray-300 hover:shadow-sm',
              {
                'cursor-not-allowed opacity-40': opt.disabled,
              }
            )}
            aria-pressed={selected}
            aria-label={name}
            title={name}
          >
            {opt.outOfStock && (
              <span
                aria-hidden
                // Dark with a white edge, so it shows on any swatch or image
                className='pointer-events-none absolute top-1/2 left-0 z-10 h-0.5 w-full -rotate-45 bg-gray-950 ring-1 ring-white'
              />
            )}
            <div
              className={cn(
                'relative size-full cursor-pointer overflow-hidden rounded',
                layout === 'grid'
                  ? 'aspect-square w-full'
                  : 'size-full max-h-15 min-h-10 max-w-15'
              )}
            >
              <Image
                {...imageProps(opt.imageSrc)}
                src={opt.imageSrc}
                alt={opt.label}
                width={layout === 'grid' ? 200 : 60}
                height={layout === 'grid' ? 200 : 60}
                className='size-full object-contain'
              />
            </div>
          </button>
        )
      })}
    </div>
  )
}
