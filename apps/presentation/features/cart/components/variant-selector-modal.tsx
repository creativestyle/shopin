'use client'

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from 'react'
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
import {
  ProductPageResponseSchema,
  type ProductPageResponse,
} from '@core/contracts/product/product-page'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { HttpError } from '@/lib/error-utils'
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
  const tCommon = useTranslations('common')
  const [productData, setProductData] = useState<ProductPageResponse | null>(
    null
  )
  const [loadFailure, setLoadFailure] = useState<
    'productLoadFailed' | 'productUnavailable'
  >()
  const [selectedOptions, setSelectedOptions] = useState<
    Record<string, string>
  >({})
  // The open sheet hides the page's toasts from screen readers: a refusal is told in the sheet
  const { handleAddToCart, isPending: isAdding } = useAddToCart({
    showError: false,
  })
  const [refusal, setRefusal] = useState<string>()
  const { fetch } = useBffFetchClient()
  const stockStatusId = useId()
  // Counts closings: an answer that comes after the sheet closed is dropped
  const closings = useRef(0)

  const loadProduct = useCallback(() => {
    const opening = closings.current
    return fetch(`/product/slug/${productSlug}/page`)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`)
        }
        const data = ProductPageResponseSchema.parse(await response.json())
        if (opening === closings.current) {
          setProductData(data)
        }
      })
      .catch((error) => {
        console.error('Failed to fetch product data:', error)
        if (opening === closings.current) {
          setLoadFailure(
            HttpError.hasStatusCode(error, 404)
              ? 'productUnavailable'
              : 'productLoadFailed'
          )
        }
      })
  }, [fetch, productSlug])

  useEffect(() => {
    // After a failure only the shopper's retry, which clears it, reads again
    if (open && !productData && !loadFailure) {
      void loadProduct()
    }
  }, [open, productData, loadFailure, loadProduct])

  // A failed re-read after a refused add keeps the product already shown
  const failure = productData ? undefined : loadFailure
  const isLoading = open && !productData && !failure

  // Closed, with or without an add: the next opening reads the product afresh
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      closings.current++
      setProductData(null)
      setLoadFailure(undefined)
      setSelectedOptions({})
      setRefusal(undefined)
    }
    onOpenChange(next)
  }

  const handleOptionChange = (key: string, value: string) => {
    setRefusal(undefined)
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

  const message = refusal ?? stockMessage ?? (failure && t(`buyBox.${failure}`))

  const handleAddToBasket = async () => {
    const variantId = getSelectedVariantId()
    if (!variantId || outOfStock || isAdding) {
      return
    }

    // Emptied first, so the same refusal again is new text and is announced
    setRefusal(undefined)
    const opening = closings.current
    const outcome = await handleAddToCart({ productId, variantId, quantity: 1 })
    if (opening !== closings.current) {
      return
    }
    if (outcome.added) {
      handleOpenChange(false)
      return
    }
    // Refused: the sheet keeps its picks and says why; refused for stock, it shows the stock now
    setRefusal(outcome.message)
    if (outcome.stockChanged) {
      await loadProduct()
    }
  }

  const isAddDisabled =
    !productData ||
    (productData.product.configurableOptions &&
      productData.product.configurableOptions.length > 0 &&
      Object.keys(selectedOptions).length <
        productData.product.configurableOptions.length)

  return (
    <Sheet
      open={open}
      onOpenChange={handleOpenChange}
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
          {/* Always mounted while open, so a sold-out pick, a refused add or a failed read is announced */}
          <p
            id={stockStatusId}
            role='status'
            className={cn(
              'text-sm/[1.6] font-bold text-gray-950',
              message && 'mb-2'
            )}
          >
            {message}
          </p>
          {failure === 'productLoadFailed' && (
            <Button
              variant='secondary'
              scheme='black'
              className='mb-2 w-full'
              onClick={() => setLoadFailure(undefined)}
            >
              {tCommon('retry')}
            </Button>
          )}
          <Button
            onClick={handleAddToBasket}
            disabled={isAddDisabled}
            // aria-disabled, not disabled: it keeps focus while adding and when sold out, so its reason is read
            aria-disabled={outOfStock || isAdding || undefined}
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
