'use client'

import { useEffect, useId, useState, type RefObject } from 'react'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { ConfigurableOptions } from '@/components/ui/configurable-options/configurable-options'
import { Button } from '@/components/ui/button'
import { useAddToCart } from '../hooks/use-add-to-cart'
import { useTranslations } from 'next-intl'
import { useBffFetchClient } from '@/lib/bff/core/bff-fetch-client'
import type { ProductPageResponse } from '@core/contracts/product/product-page'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { cn } from '@/lib/utils'
import { getProductStock } from '@/features/product/product-stock'

interface VariantSelectorModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  productId: string
  productSlug: string
  productName: string
  restoreFocusRef?: RefObject<HTMLElement | null>
}

export function VariantSelectorModal({
  open,
  onOpenChange,
  productId,
  productSlug,
  productName,
  restoreFocusRef,
}: VariantSelectorModalProps) {
  const t = useTranslations('product')
  const [productData, setProductData] = useState<ProductPageResponse | null>(
    null
  )
  const [selectedOptions, setSelectedOptions] = useState<
    Record<string, string>
  >({})
  const { handleAddToCart, isPending: isAdding } = useAddToCart()
  const { fetch } = useBffFetchClient()
  const stockStatusId = useId()

  useEffect(() => {
    if (open && !productData) {
      fetch(`/product/slug/${productSlug}/page`)
        .then((response) => response.json())
        .then((data: ProductPageResponse) => {
          setProductData(data)
        })
        .catch((error) => {
          console.error('Failed to fetch product data:', error)
        })
    }
  }, [open, productSlug, productData, fetch])

  const isLoading = open && !productData

  const handleOptionChange = (key: string, value: string) => {
    setSelectedOptions((prev) => ({ ...prev, [key]: value }))
  }

  const getSelectedVariantId = () => {
    if (
      !productData?.product.variants ||
      !productData.product.variants.length
    ) {
      return productData?.product.variantId
    }

    const selectedVariant = productData.product.variants.find((variant) => {
      return Object.entries(selectedOptions).every(
        ([key, value]) =>
          variant.attributes?.find((a) => a.name === key)?.value === value
      )
    })

    return selectedVariant?.id || productData.product.variantId
  }

  const optionCount = productData?.product.configurableOptions?.length ?? 0
  const allPicked = Object.keys(selectedOptions).length >= optionCount
  const stock = productData
    ? getProductStock(
        productData.product,
        allPicked ? (getSelectedVariantId() ?? null) : null
      )
    : 'inStock'
  const outOfStock = stock !== 'inStock'
  const stockMessage =
    stock === 'outOfStock'
      ? t('buyBox.productOutOfStock')
      : stock === 'variantOutOfStock'
        ? t('buyBox.variantOutOfStock')
        : undefined

  const handleAddToBasket = async () => {
    const variantId = getSelectedVariantId()
    if (!variantId || outOfStock) {
      return
    }

    // A refused add keeps the sheet and its picks, so the shopper can choose again
    if (!(await handleAddToCart({ productId, variantId, quantity: 1 }))) {
      return
    }
    onOpenChange(false)
    setProductData(null)
    setSelectedOptions({})
  }

  const isAddDisabled =
    isAdding ||
    isLoading ||
    (productData?.product.configurableOptions &&
      productData.product.configurableOptions.length > 0 &&
      Object.keys(selectedOptions).length <
        productData.product.configurableOptions.length)

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
    >
      <SheetContent
        className='md:max-w-md'
        restoreFocusRef={restoreFocusRef}
      >
        <SheetHeader className='text-center'>
          <SheetTitle className='font-normal'>{productName}</SheetTitle>
        </SheetHeader>

        <SheetBody>
          {isLoading ? (
            <div className='flex flex-1 items-center justify-center'>
              <LoadingSpinner />
            </div>
          ) : (
            productData?.product && (
              <div className='flex flex-col gap-6'>
                <SheetDescription className='text-sm text-gray-700'>
                  {t('buyBox.selectVariant')}
                </SheetDescription>
                {productData.product.configurableOptions &&
                  productData.product.configurableOptions.length > 0 && (
                    <ConfigurableOptions
                      options={productData.product.configurableOptions}
                      selected={selectedOptions}
                      onChangeOption={handleOptionChange}
                      variants={productData.product.variants}
                      layout='grid'
                    />
                  )}
              </div>
            )
          )}
        </SheetBody>

        <SheetFooter className='border-t border-gray-200'>
          {/* Always mounted while open, so picking a sold-out variant announces the message */}
          <p
            id={stockStatusId}
            role='status'
            className={cn(
              'text-sm/[1.6] font-bold text-gray-950',
              stockMessage && 'mb-2'
            )}
          >
            {stockMessage}
          </p>
          <Button
            onClick={handleAddToBasket}
            disabled={isAddDisabled}
            // aria-disabled, not disabled: it keeps focus, so the reason it describes is read
            aria-disabled={outOfStock || undefined}
            aria-describedby={stockStatusId}
            className='w-full aria-disabled:pointer-events-none aria-disabled:bg-gray-50 aria-disabled:text-gray-400'
            aria-busy={isAdding}
          >
            {isAdding ? (
              <>
                <LoadingSpinner className='mr-2 size-4' />
                {t('buyBox.adding')}
              </>
            ) : (
              t('buyBox.addToBasket')
            )}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
