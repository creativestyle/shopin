'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import CartIcon from '@/public/icons/cart.svg'
import { useTranslations } from 'next-intl'
import { useAddToCart } from './hooks/use-add-to-cart'
import { useAddToCartModal } from './cart-add-to-cart-modal-provider'
import { VariantSelectorModal } from './components/variant-selector-modal'

interface AddToCartProps {
  className?: string
  productId: string
  productSlug?: string
  productName?: string
  variantId?: string
  variantCount?: number
  variant?: 'primary' | 'secondary' | 'tertiary'
  showLoadingText?: boolean
  /** The variant cannot be bought: the button stays focusable, announced as unavailable, and adds nothing. */
  outOfStock?: boolean
  /** The id of the element that says why the button is unavailable. */
  describedBy?: string
}

export function AddToCart({
  className = 'w-full',
  productId,
  productSlug,
  productName,
  variantId,
  variantCount,
  variant = 'primary',
  showLoadingText = false,
  outOfStock = false,
  describedBy,
}: AddToCartProps) {
  const t = useTranslations('product.buyBox')
  const { handleAddToCart, isPending } = useAddToCart()
  const { setTrigger } = useAddToCartModal()
  const [showVariantSelector, setShowVariantSelector] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const handleClick = async (e: React.MouseEvent | React.FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (outOfStock) {
      return
    }

    // Register before `isPending` disables the button and blurs it.
    setTrigger(buttonRef.current)

    // If product has multiple variants and we need to select one, show modal
    const needsVariantSelection =
      variantCount && variantCount > 1 && productSlug && productName

    if (needsVariantSelection) {
      setShowVariantSelector(true)
      return
    }

    // Otherwise, add directly to cart; without a variant the platform adds its default one
    await handleAddToCart({
      productId,
      variantId,
      quantity: 1,
    })
  }

  return (
    <>
      <Button
        ref={buttonRef}
        onClick={handleClick}
        variant={variant}
        // aria-disabled, not disabled: it keeps focus, so the reason it describes is read
        className={cn(
          'aria-disabled:pointer-events-none aria-disabled:bg-gray-50 aria-disabled:text-gray-400',
          className
        )}
        disabled={isPending}
        aria-disabled={outOfStock || undefined}
        aria-describedby={describedBy}
      >
        <CartIcon className='size-5' />
        {showLoadingText && isPending ? t('adding') : t('addToBasket')}
      </Button>

      {variantCount && variantCount > 1 && productSlug && productName && (
        <VariantSelectorModal
          open={showVariantSelector}
          onOpenChange={setShowVariantSelector}
          productId={productId}
          productSlug={productSlug}
          productName={productName}
          restoreFocusRef={buttonRef}
        />
      )}
    </>
  )
}
