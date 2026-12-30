'use client'

import { useEffect, useRef } from 'react'
import { linesAboveStock } from '@core/contracts/cart/cart'
import { CartItem } from './components/cart-item/cart-item'
import { CartSummary } from './components/cart-summary'
import { CartActions } from './components/cart-actions'
import { CartExtra } from './cart-extra'
import { EmptyCart } from './components/empty-cart'
import { useTranslations } from 'next-intl'
import { useCart } from './cart-use-cart'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { ErrorDisplay } from '@/components/ui/error-display'
import { focusFellToPage } from '@/lib/focus'

export function CartContent() {
  const t = useTranslations('cart')
  const { cart, isLoading, error } = useCart()
  const hasItems = !!cart?.itemCount
  const hadItems = useRef(false)
  const emptyMessageRef = useRef<HTMLParagraphElement>(null)

  // The content unmounts with its last item, so hand focus to the message that replaces it
  useEffect(() => {
    if (hadItems.current && !hasItems && focusFellToPage()) {
      emptyMessageRef.current?.focus()
    }
    hadItems.current = hasItems
  }, [hasItems])

  if (isLoading) {
    return <LoadingSpinner className='size-8' />
  }

  if (error) {
    return (
      <div className='flex flex-col items-center'>
        <ErrorDisplay centered>{t('errors.fetchCart')}</ErrorDisplay>
      </div>
    )
  }

  if (!cart || cart.itemCount === 0) {
    return <EmptyCart messageRef={emptyMessageRef} />
  }

  const aboveStock = linesAboveStock(cart.lineItems)

  return (
    <div className='flex flex-col gap-4 xl:flex-row xl:gap-8'>
      <div className='min-w-0 flex-1'>
        <div className='space-y-0'>
          {cart.lineItems.map((item) => (
            <CartItem
              key={item.id}
              item={item}
              stock={aboveStock.get(item.id)}
            />
          ))}
        </div>
        <CartExtra cart={cart} />
      </div>
      <div className='h-fit xl:sticky xl:top-[calc(var(--top-bar-height,0px)+1rem)] xl:w-full xl:max-w-lg'>
        <CartSummary
          cart={cart}
          actions={<CartActions />}
        />
      </div>
    </div>
  )
}
