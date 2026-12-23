'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import HeartIcon from '@/public/icons/heart.svg'
import HeartFilledIcon from '@/public/icons/heart-filled.svg'
import { useWishlistOperations } from './hooks/use-wishlist-operations'
import { useWishlistProductIds } from './hooks/use-wishlist-product-ids'
import { getWishlistItemKey } from './lib/get-wishlist-item-key'

interface AddToWishlistProps {
  className?: string
  productId: string
  variantId?: string
}

export function AddToWishlist({
  className,
  productId,
  variantId,
}: AddToWishlistProps) {
  const t = useTranslations('product.buyBox')
  const { toggleWishlist, isAddingToWishlist, isRemovingFromWishlist } =
    useWishlistOperations()
  const { productKeys } = useWishlistProductIds()

  // Check if this specific product variant is in wishlist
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

  const handleClick = async () => {
    const isPending = isAddingToWishlist || isRemovingFromWishlist
    if (isPending || saving.current) {
      return
    }

    saving.current = true
    const previousState = isInWishlist

    try {
      // Optimistically update UI
      setIsInWishlist(!previousState)

      // Perform the action - use variantId if available, otherwise use productId
      await toggleWishlist(productId, previousState, variantId)
    } catch (error) {
      // Revert on error
      setIsInWishlist(previousState)
    } finally {
      saving.current = false
    }
  }

  return (
    <div className={className}>
      <Button
        variant='secondary'
        scheme='black'
        onClick={handleClick}
        className='w-full'
        aria-label={
          isInWishlist ? t('wishlistRemoveAria') : t('wishlistSaveAria')
        }
        // Not disabled: the pressed heart keeps keyboard focus, and presses meanwhile are ignored
        aria-disabled={
          isAddingToWishlist || isRemovingFromWishlist || undefined
        }
      >
        {isInWishlist ? (
          <HeartFilledIcon className='size-5' />
        ) : (
          <HeartIcon className='size-5' />
        )}
      </Button>
    </div>
  )
}
