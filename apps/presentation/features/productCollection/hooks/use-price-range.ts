'use client'

import { useState, useCallback } from 'react'
import { useLocale } from 'next-intl'
import type { PriceRange } from '@core/contracts/product-collection/product-collection'
import { parsePriceInput, rangeMoney } from '../lib/price-utils'

type Bound = 'min' | 'max'

export function usePriceRange(
  priceRange: PriceRange | undefined,
  currentPriceMin: number | undefined,
  currentPriceMax: number | undefined,
  onPriceRangeApply: (
    localMin: number,
    localMax: number,
    rangeMin: number,
    rangeMax: number
  ) => void
) {
  const minPrice = priceRange?.minPriceInCents ?? 0
  const maxPrice = priceRange?.maxPriceInCents ?? 100000
  const { fractionDigits } = rangeMoney(priceRange, useLocale())
  const [localPriceMin, setLocalPriceMin] = useState(
    currentPriceMin ?? minPrice
  )
  const [localPriceMax, setLocalPriceMax] = useState(
    currentPriceMax ?? maxPrice
  )
  // What the shopper is typing into each input, read on blur or Enter; a navigation leaves it be
  const [typed, setTypedState] = useState<Partial<Record<Bound, string>>>({})
  const [prev, setPrev] = useState({
    currentPriceMin,
    currentPriceMax,
    minPrice,
    maxPrice,
  })

  if (
    prev.currentPriceMin !== currentPriceMin ||
    prev.currentPriceMax !== currentPriceMax ||
    prev.minPrice !== minPrice ||
    prev.maxPrice !== maxPrice
  ) {
    setPrev({ currentPriceMin, currentPriceMax, minPrice, maxPrice })
    setLocalPriceMin(currentPriceMin ?? minPrice)
    setLocalPriceMax(currentPriceMax ?? maxPrice)
  }

  const applyPriceRange = useCallback(
    (min: number = localPriceMin, max: number = localPriceMax) => {
      onPriceRangeApply(min, max, minPrice, maxPrice)
    },
    [localPriceMin, localPriceMax, minPrice, maxPrice, onPriceRangeApply]
  )

  const inRange = (value: number) =>
    Math.min(maxPrice, Math.max(minPrice, value))

  /** The slider moved: only the thumb that moved, so a bound typed and committed in the same press keeps its value */
  const slide = ([min, max]: number[]) => {
    if (min !== localPriceMin) {
      setLocalPriceMin(inRange(min))
    }
    if (max !== localPriceMax) {
      setLocalPriceMax(inRange(max))
    }
  }

  /** The slider let go: applies its range; a value past the range's ends only when it changes once clamped */
  const commitSlide = ([min, max]: number[]) => {
    const [nextMin, nextMax] = [inRange(min), inRange(max)]
    const clamped = nextMin !== min || nextMax !== max
    if (!clamped || nextMin !== localPriceMin || nextMax !== localPriceMax) {
      applyPriceRange(nextMin, nextMax)
    }
  }

  const setTyped = (bound: Bound, text: string) =>
    setTypedState((current) => ({ ...current, [bound]: text }))

  /** Reads what was typed into `bound`, keeps it within the range and the other bound, and applies a changed range */
  const commitTyped = (bound: Bound) => {
    const text = typed[bound]
    if (text === undefined) {
      return
    }
    setTypedState((current) => ({ ...current, [bound]: undefined }))
    const amount = parsePriceInput(text, fractionDigits)
    if (amount === undefined) {
      return
    }
    const min =
      bound === 'min'
        ? Math.max(minPrice, Math.min(amount, localPriceMax))
        : localPriceMin
    const max =
      bound === 'max'
        ? Math.min(maxPrice, Math.max(amount, localPriceMin))
        : localPriceMax
    setLocalPriceMin(min)
    setLocalPriceMax(max)
    if (min !== localPriceMin || max !== localPriceMax) {
      applyPriceRange(min, max)
    }
  }

  return {
    minPrice,
    maxPrice,
    localPriceMin,
    localPriceMax,
    slide,
    commitSlide,
    typed,
    setTyped,
    commitTyped,
  }
}
