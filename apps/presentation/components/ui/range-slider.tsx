'use client'

import * as React from 'react'
import * as SliderPrimitive from '@radix-ui/react-slider'

import { cn } from '@/lib/utils'

type SliderProps = React.ComponentProps<typeof SliderPrimitive.Root> & {
  /** Each thumb's accessible name, in thumb order */
  thumbLabels?: string[]
  /** A thumb's value as a screen reader should say it; with `value` only */
  formatValueText?: (value: number) => string
}

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  thumbLabels,
  formatValueText,
  ...props
}: SliderProps) {
  const _values = value ?? defaultValue ?? [min, max]

  return (
    <SliderPrimitive.Root
      data-slot='slider'
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        'relative flex w-full touch-none items-center select-none',
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot='slider-track'
        className='relative h-1.5 w-full grow overflow-hidden rounded-full bg-gray-200'
      >
        <SliderPrimitive.Range
          data-slot='slider-range'
          className='absolute h-full bg-gray-950'
        />
      </SliderPrimitive.Track>
      {_values.map((thumbValue, index) => (
        <SliderPrimitive.Thumb
          key={index}
          data-slot='slider-thumb'
          aria-label={thumbLabels?.[index]}
          aria-valuetext={
            value && formatValueText ? formatValueText(thumbValue) : undefined
          }
          className='block size-4 rounded-full border border-gray-400 bg-white shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50'
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
