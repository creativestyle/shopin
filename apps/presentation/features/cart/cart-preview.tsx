'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import type { CartResponse } from '@core/contracts/cart/cart'
import type { OrderResponse } from '@core/contracts/order/order'
import { useMediaQuery } from '@/hooks/use-media-query'
import { focusFellToPage } from '@/lib/focus'
import { CartSummary } from './components/cart-summary'
import { CartItemCompactList } from './components/cart-item-compact-list'
import { ShowMoreProducts } from './components/show-more-products'

// Kept across checkout steps, which each mount a new summary. Written only in the browser: a server shares it between shoppers.
let seenLineIds: ReadonlySet<string> = new Set()

interface CartPreviewProps {
  /** Cart (e.g. checkout steps) or order (e.g. thank you page) */
  cart: CartResponse | OrderResponse
  /** Show promo code section. Default false for thank you page. */
  showPromoCode?: boolean
  className?: string
  /**
   * When true (e.g. checkout steps), line items are in a scrollable area with "show more" indicator.
   * When false/omitted, simple non-scrollable list (e.g. thank you page).
   */
  scrollable?: boolean
}

/**
 * Whole cart/order preview: products (line items) + optional show more + price summary.
 * Exported from cart feature for use in checkout steps and thank you page.
 */
export function CartPreview({
  cart,
  showPromoCode = false,
  className,
  scrollable = false,
}: CartPreviewProps) {
  const t = useTranslations('common')
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const sentinelRef = React.useRef<HTMLDivElement>(null)
  const firstRevealedRef = React.useRef<HTMLDivElement>(null)
  const lineItems = cart.lineItems ?? []
  const hasScroll = scrollable
  const [isExpanded, setIsExpanded] = React.useState(false)
  const [seenIds, setSeenIds] = React.useState(seenLineIds)
  const isDesktop = useMediaQuery('(min-width: 1024px)')

  const VISIBLE_COUNT = 2
  const hiddenCount = lineItems.length - VISIBLE_COUNT
  const hasHidden = hiddenCount > 0
  const allSeen = lineItems.every(({ id }) => seenIds.has(id))
  const isCollapsed =
    hasScroll && isDesktop && hasHidden && !isExpanded && !allSeen

  const markAllSeen = React.useCallback(() => {
    seenLineIds = new Set(cart.lineItems?.map(({ id }) => id))
    setSeenIds(seenLineIds)
  }, [cart.lineItems])

  // The count button unmounts once pressed, so hand focus to the first line it revealed
  React.useEffect(() => {
    if (isExpanded && focusFellToPage()) {
      firstRevealedRef.current?.focus()
    }
  }, [isExpanded])

  return (
    <div className={className}>
      {/* Products */}
      {hasScroll && scrollRef && sentinelRef ? (
        <div
          ref={scrollRef}
          className='flex-1 overflow-y-auto px-6 focus:outline-none focus-visible:shadow-[inset_0_0_3px_rgba(0,0,0,0.3)]'
          {...(isDesktop && {
            'tabIndex': 0,
            'role': 'region',
            'aria-label': t('products'),
          })}
        >
          <CartItemCompactList
            items={lineItems}
            visibleCount={VISIBLE_COUNT}
            isExpanded={!isCollapsed}
            firstRevealedRef={firstRevealedRef}
          />
          {/* Overlaps the list by 1 px: at fractional heights a marker without height stays just below the box's edge */}
          <div
            ref={sentinelRef}
            className='-mt-px h-px w-full'
          />
        </div>
      ) : (
        <CartItemCompactList items={lineItems} />
      )}

      {/* Show more products */}
      {hasScroll && scrollRef && sentinelRef && (
        <>
          <div className='shrink-0 px-6'>
            {!allSeen && (
              <ShowMoreProducts
                scrollRef={scrollRef}
                sentinelRef={sentinelRef}
                onExpand={isCollapsed ? () => setIsExpanded(true) : undefined}
                onAllSeen={isCollapsed ? undefined : markAllSeen}
                hiddenCount={hiddenCount}
              />
            )}
          </div>
          <div className='shrink-0'>
            <div className='h-px bg-gray-100' />
          </div>
        </>
      )}

      {/* Price summary */}
      <div className={hasScroll ? 'shrink-0 p-6 pt-6' : 'pt-4'}>
        <CartSummary
          cart={cart}
          variant='checkout'
          showPromoCode={showPromoCode}
        />
      </div>
    </div>
  )
}
