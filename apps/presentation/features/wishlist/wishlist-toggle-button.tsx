'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import HeartIcon from '@/public/icons/heart.svg'
import HeartFilledIcon from '@/public/icons/heart-filled.svg'
import { cn } from '@/lib/utils'
import { useWishlistOperations } from './hooks/use-wishlist-operations'
import { useWishlistProductIds } from './hooks/use-wishlist-product-ids'
import { getWishlistItemKey } from './lib/get-wishlist-item-key'
import { Button } from '@/components/ui/button'

type WishlistToggleVariant = 'product-card' | 'cart'

interface WishlistToggleButtonProps {
  productId: string
  variantId?: string
  variant: WishlistToggleVariant
  showText?: boolean
  className?: string
}

export function WishlistToggleButton({
  productId,
  variantId,
  variant,
  showText = false,
  className,
}: WishlistToggleButtonProps) {
  const t = useTranslations('product.buyBox')
  const tCart = useTranslations('cart')
  const { toggleWishlist, isAddingToWishlist, isRemovingFromWishlist } =
    useWishlistOperations()
  const { productKeys } = useWishlistProductIds()

  const wishlistKey = getWishlistItemKey(productId, variantId)
  const isInWishlistOnServer = productKeys.has(wishlistKey)
  const [isInWishlist, setIsInWishlist] = useState(isInWishlistOnServer)
  const saving = useRef(false)

  // Sync local state when server state changes (adjusting state during render)
  const [prevIsInWishlistOnServer, setPrevIsInWishlistOnServer] =
    useState(isInWishlistOnServer)
  if (isInWishlistOnServer !== prevIsInWishlistOnServer) {
    setPrevIsInWishlistOnServer(isInWishlistOnServer)
    setIsInWishlist(isInWishlistOnServer)
  }

  const handleClick = async (e?: React.MouseEvent) => {
    if (variant === 'product-card') {
      e?.preventDefault()
      e?.stopPropagation()
    }

    const isPending = isAddingToWishlist || isRemovingFromWishlist
    if (isPending || saving.current) {
      return
    }

    saving.current = true
    const previousState = isInWishlist
    try {
      setIsInWishlist(!previousState)
      await toggleWishlist(productId, previousState, variantId)
    } catch {
      setIsInWishlist(previousState)
    } finally {
      saving.current = false
    }
  }

  const isPending = isAddingToWishlist || isRemovingFromWishlist
  const labelText = isInWishlist
    ? t('wishlistRemoveAria')
    : tCart('item.addToWishlist')

  if (variant === 'product-card') {
    return (
      <Button
        size={showText ? 'auto' : 'icon'}
        scheme='white'
        className={cn(
          'absolute top-1 right-1 z-2 flex size-8 cursor-pointer border border-gray-100',
          className
        )}
        onClick={handleClick}
        // Not disabled: the pressed heart keeps keyboard focus, and presses meanwhile are ignored
        aria-disabled={isPending || undefined}
        aria-pressed={isInWishlist}
        aria-label={
          isInWishlist ? t('wishlistRemoveAria') : t('wishlistSaveAria')
        }
      >
        {isInWishlist ? (
          <HeartFilledIcon className='size-4 text-gray-700' />
        ) : (
          <HeartIcon className='size-4 text-gray-700' />
        )}
      </Button>
    )
  }

  return (
    <Button
      size={showText ? 'auto' : 'icon-sm'}
      scheme='black'
      variant='tertiary'
      onClick={() => handleClick()}
      aria-disabled={isPending || undefined}
      className={className}
      aria-pressed={isInWishlist}
      aria-label={
        showText
          ? undefined
          : isInWishlist
            ? t('wishlistRemoveAria')
            : t('wishlistSaveAria')
      }
    >
      {isInWishlist ? (
        <HeartFilledIcon className='h-6 w-6 shrink-0 text-gray-700' />
      ) : (
        <HeartIcon className='h-6 w-6 shrink-0 text-gray-700' />
      )}
      {showText && (
        <span
          className={cn(
            'text-sm/[1.6] font-normal whitespace-pre text-gray-700',
            'underline decoration-solid underline-offset-auto'
          )}
        >
          {labelText}
        </span>
      )}
    </Button>
  )
}
