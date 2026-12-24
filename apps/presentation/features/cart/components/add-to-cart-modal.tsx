'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { linesAboveStock } from '@core/contracts/cart/cart'
import { CartItemCompact } from './cart-item/cart-item-compact'
import { useCart } from '../cart-use-cart'
import { CartSummary } from './cart-summary'
import { CartActions } from './cart-actions'
import { ShowMoreProducts } from './show-more-products'
import type { AddToCartModalNotice } from '../cart-add-to-cart-modal-provider'

interface AddToCartModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  restoreFocusRef?: React.RefObject<HTMLElement | null>
  notice?: AddToCartModalNotice | null
  /** Called once the sheet has finished closing. */
  onClosed?: () => void
}

export function AddToCartModal({
  open,
  onOpenChange,
  restoreFocusRef,
  notice,
  onClosed,
}: AddToCartModalProps) {
  const t = useTranslations('cart')
  const tCommon = useTranslations('common')
  const { cart, refetch, error } = useCart()
  const aboveStock = linesAboveStock(cart?.lineItems ?? [])
  const productsScrollRef = React.useRef<HTMLDivElement>(null)
  const scrollSentinelRef = React.useRef<HTMLDivElement>(null)
  const wasOpenRef = React.useRef(false)

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      refetch()
    }
    wasOpenRef.current = open
  }, [open, refetch])

  if (error || !cart || cart.itemCount === 0) {
    return null
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
    >
      <SheetContent
        className='md:max-w-md'
        restoreFocusRef={restoreFocusRef}
        onCloseAutoFocus={() => onClosed?.()}
      >
        <SheetHeader className='text-center'>
          <SheetTitle className='font-normal'>
            {t('titleWithCount', { count: cart.itemCount })}
          </SheetTitle>
        </SheetHeader>

        <div
          ref={productsScrollRef}
          tabIndex={0}
          role='region'
          aria-label={tCommon('scrollableDialogContent')}
          className='flex flex-1 flex-col overflow-y-auto p-4 focus:outline-none focus-visible:shadow-[inset_0_0_3px_rgba(0,0,0,0.3)]'
        >
          {/* Doubles as the dialog description so the confirmation is announced on open. */}
          <SheetDescription
            asChild
            className='mb-0 text-sm/[1.6] font-normal text-gray-700'
          >
            <div className='flex w-full shrink-0 flex-col gap-4'>
              <div className='flex w-full items-center gap-4 overflow-clip rounded-lg bg-green-100 p-4'>
                <p className='min-w-0 flex-1'>
                  {notice?.message ?? t('addToCartModal.toastMessage')}
                </p>
              </div>
              {notice?.notAdded && (
                <div className='w-full rounded-lg bg-orange-100 p-4'>
                  <p>{notice.notAdded.message}</p>
                  <ul className='mt-1 list-disc pl-5'>
                    {notice.notAdded.lines.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </SheetDescription>

          <div className='mt-0 w-full space-y-0 pb-10'>
            {[...cart.lineItems].reverse().map((item) => (
              <CartItemCompact
                key={item.id}
                item={item}
                stock={aboveStock.get(item.id)}
              />
            ))}
          </div>

          <div
            ref={scrollSentinelRef}
            className='h-0 w-full'
          />
        </div>

        <SheetFooter className='flex-col items-start px-0 pt-6 pb-4'>
          <ShowMoreProducts
            scrollRef={productsScrollRef}
            sentinelRef={scrollSentinelRef}
          />
          <CartSummary
            cart={cart}
            variant='modal'
            actions={
              <CartActions
                variant='modal'
                onClose={() => onOpenChange(false)}
              />
            }
          />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
