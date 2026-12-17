import * as React from 'react'
import type { ConfigurableOptionResponse } from '@core/contracts/product/configurable-option'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import { buildSelectionFromVariantId } from './helpers'
import { useVariantUrl } from './use-variant-url'

export function useConfigurableSelection(
  options: ConfigurableOptionResponse[] | undefined,
  variants: ProductDetailsResponse['variants'] | undefined,
  renderedVariantId?: string
) {
  const resolvedOptions = options ?? []
  const { updateUrl, variantId: urlVariantId } = useVariantUrl()
  // The variant the page renders (and adds); an unknown ?variantId renders the default
  const variantId = renderedVariantId ?? urlVariantId

  const optionKeys = resolvedOptions.map((o) => o.key)
  const currentSelectionFromVariant = buildSelectionFromVariantId(
    variantId,
    variants,
    resolvedOptions
  )

  const variantMatchesSelection = (
    variant: NonNullable<typeof variants>[number],
    selection: Record<string, string>
  ) => {
    return Object.entries(selection).every(
      ([attributeKey, selectedValue]) =>
        variant.attributes?.find((a) => a.name === attributeKey)?.value ===
        selectedValue
    )
  }

  const keptPicks = (
    variant: NonNullable<typeof variants>[number],
    selection: Record<string, string>
  ) =>
    Object.entries(selection).filter(([k, v]) =>
      variantMatchesSelection(variant, { [k]: v })
    ).length

  const isCandidateAvailable = (
    optionKey: string,
    candidateValue: string,
    currentSelection: Record<string, string>
  ) => {
    if (!variants || variants.length === 0) {
      return true
    }
    const testSelection = { ...currentSelection, [optionKey]: candidateValue }
    return variants.some((variant) =>
      variantMatchesSelection(variant, testSelection)
    )
  }

  // In stock first, then the most current picks kept
  const ranksAbove = (
    variant: NonNullable<typeof variants>[number],
    other: NonNullable<typeof variants>[number],
    selection: Record<string, string>
  ) => {
    const stocked =
      Number(variant.availableQuantity !== 0) -
      Number(other.availableQuantity !== 0)
    return stocked !== 0
      ? stocked > 0
      : keptPicks(variant, selection) > keptPicks(other, selection)
  }

  // No variant has these picks: the variant with the clicked value that ranks highest
  const fallbackFor = (
    key: string,
    value: string,
    nextSelection: Record<string, string>
  ) =>
    variants?.some((v) => variantMatchesSelection(v, nextSelection))
      ? undefined
      : variants
          ?.filter((v) => variantMatchesSelection(v, { [key]: value }))
          .reduce<
            NonNullable<typeof variants>[number] | undefined
          >((best, v) => (!best || ranksAbove(v, best, nextSelection) ? v : best), undefined)

  // Sold out: every variant a click on the value can land on has a tracked stock of 0
  const isCandidateSoldOut = (
    optionKey: string,
    candidateValue: string,
    currentSelection: Record<string, string>
  ) => {
    const nextSelection = { ...currentSelection, [optionKey]: candidateValue }
    const fallback = fallbackFor(optionKey, candidateValue, nextSelection)
    const reached = fallback
      ? [fallback]
      : (variants ?? []).filter((v) =>
          variantMatchesSelection(v, nextSelection)
        )
    return reached.length > 0 && reached.every((v) => v.availableQuantity === 0)
  }

  // Picks a fallback replaced besides the clicked one, for the live region
  const [changedPicks, setChangedPicks] = React.useState<[string, string][]>([])
  const [internalSelected, setInternalSelected] = React.useState<
    Record<string, string>
  >(() =>
    Object.keys(currentSelectionFromVariant).length > 0
      ? currentSelectionFromVariant
      : {}
  )

  // Re-sync selection when the selection resolved from the URL variant changes
  // (adjusting state during render). Keyed on the resolved selection's contents,
  // not just variantId, so it also syncs when variants/options load after the
  // URL already holds an ID.
  const resolvedSelectionKey = JSON.stringify(
    Object.entries(currentSelectionFromVariant).sort(([a], [b]) =>
      a.localeCompare(b)
    )
  )
  const [syncedSelectionKey, setSyncedSelectionKey] =
    React.useState(resolvedSelectionKey)
  if (resolvedSelectionKey !== syncedSelectionKey) {
    setSyncedSelectionKey(resolvedSelectionKey)
    if (variantId && Object.keys(currentSelectionFromVariant).length > 0) {
      setInternalSelected(currentSelectionFromVariant)
    }
  }

  const handleChange = (key: string, value: string) => {
    // The shown value stays picked: un-picking would drop to the default variant
    if (internalSelected[key] === value) {
      return
    }
    const nextSelection = { ...internalSelected, [key]: value }
    // No variant has these picks: keep the click, take the rest from the fallback
    const fallback = fallbackFor(key, value, nextSelection)
    if (fallback) {
      const fallbackSelection = buildSelectionFromVariantId(
        fallback.id,
        variants,
        resolvedOptions
      )
      setChangedPicks(
        Object.entries(fallbackSelection).filter(
          ([k, v]) => k !== key && internalSelected[k] !== v
        )
      )
      setInternalSelected(fallbackSelection)
      updateUrl(fallback.id)
      return
    }
    setChangedPicks([])
    setInternalSelected(nextSelection)

    const allSelected =
      optionKeys.length > 0 && optionKeys.every((k) => !!nextSelection[k])
    if (allSelected && variants && variants.length > 0) {
      const matchingVariants = variants.filter((variant) =>
        variantMatchesSelection(variant, nextSelection)
      )
      if (matchingVariants.length === 1) {
        const matchedVariantId = matchingVariants[0]?.id
        if (matchedVariantId) {
          updateUrl(matchedVariantId)
          return
        }
      }
      updateUrl()
      return
    }

    updateUrl()
  }

  return {
    selection: internalSelected,
    changedPicks,
    setSelection: setInternalSelected,
    handleChange,
    isCandidateAvailable,
    isCandidateSoldOut,
  }
}
