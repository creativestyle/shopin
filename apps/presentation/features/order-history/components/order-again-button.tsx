'use client'

import { type FC, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useAddToCartModal } from '@/features/cart/cart-add-to-cart-modal-provider'
import ReloadIcon from '@/public/icons/reload.svg'
import { useReorder } from '../hooks/use-reorder'

interface OrderAgainButtonProps {
  orderId: string
  /** Added to the accessible name where several orders are listed. */
  orderNumber?: string
  /** `link` matches the list row's "View order" action; `button` is the outlined button. */
  appearance?: 'button' | 'link'
  className?: string
}

export const OrderAgainButton: FC<OrderAgainButtonProps> = ({
  orderId,
  orderNumber,
  appearance = 'button',
  className,
}) => {
  const t = useTranslations('orderHistory')
  const { handleReorder, isPending, isAnyPending } = useReorder()
  const { setTrigger } = useAddToCartModal()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const isLink = appearance === 'link'

  const handleClick = async () => {
    if (isAnyPending) {
      return
    }
    setTrigger(buttonRef.current)
    await handleReorder(orderId)
  }

  // aria-disabled, not disabled: the button keeps focus while the reorder runs
  return (
    <Button
      ref={buttonRef}
      type='button'
      variant={isLink ? 'tertiary' : 'secondary'}
      scheme='black'
      size={isLink ? 'auto' : 'default'}
      className={cn(
        'aria-disabled:pointer-events-none aria-disabled:text-gray-400',
        isLink
          ? 'h-auto w-auto hover:underline'
          : 'aria-disabled:border-gray-300 aria-disabled:bg-transparent',
        className
      )}
      onClick={handleClick}
      aria-disabled={isAnyPending}
      aria-busy={isPending}
    >
      {isPending ? t('orderAgain.adding') : t('orderAgain.button')}
      {orderNumber && (
        <span className='sr-only'> {t('orderNumber', { orderNumber })}</span>
      )}
      {isLink && (
        <ReloadIcon
          className='size-5'
          aria-hidden='true'
        />
      )}
    </Button>
  )
}
