'use client'

import { type FC, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useAddToCartModal } from '@/features/cart/cart-add-to-cart-modal-provider'
import { useReorder } from '../hooks/use-reorder'

interface OrderAgainButtonProps {
  orderId: string
  /** Added to the accessible name where several orders are listed. */
  orderNumber?: string
  className?: string
}

export const OrderAgainButton: FC<OrderAgainButtonProps> = ({
  orderId,
  orderNumber,
  className,
}) => {
  const t = useTranslations('orderHistory')
  const { handleReorder, isPending, isAnyPending } = useReorder()
  const { setTrigger } = useAddToCartModal()
  const buttonRef = useRef<HTMLButtonElement>(null)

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
      variant='secondary'
      scheme='black'
      size='sm'
      className={cn(
        'aria-disabled:pointer-events-none aria-disabled:border-gray-300 aria-disabled:bg-transparent aria-disabled:text-gray-400',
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
    </Button>
  )
}
