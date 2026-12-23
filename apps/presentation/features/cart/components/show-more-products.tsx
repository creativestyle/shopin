'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import ChevronDownIcon from '@/public/icons/chevron-down.svg'
import { Button } from '@/components/ui/button'
import { preferredScrollBehavior } from '@/lib/reduced-motion'

interface ShowMoreProductsProps {
  scrollRef: React.RefObject<HTMLDivElement | null>
  sentinelRef: React.RefObject<HTMLDivElement | null>
  /** Number of hidden items. When > 0, shows "more products (X+)" on desktop. */
  hiddenCount?: number
  /** Called when the "more products (X+)" button is clicked. */
  onExpand?: () => void
}

export function ShowMoreProducts({
  scrollRef,
  sentinelRef,
  hiddenCount,
  onExpand,
}: ShowMoreProductsProps) {
  const t = useTranslations('cart')
  const [showMoreProducts, setShowMoreProducts] = React.useState(false)
  const [isScrolledToBottom, setIsScrolledToBottom] = React.useState(false)
  const [hasScrollableContent, setHasScrollableContent] = React.useState(false)

  React.useEffect(() => {
    if (!scrollRef.current || !sentinelRef.current) {
      setIsScrolledToBottom(false)
      setHasScrollableContent(false)
      return
    }

    const scrollElement = scrollRef.current
    const sentinelElement = sentinelRef.current
    let isMounted = true

    const checkScrollability = () => {
      if (!isMounted) {
        return
      }
      const isScrollable =
        scrollElement.scrollHeight > scrollElement.clientHeight
      setHasScrollableContent(isScrollable)
    }

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (!isMounted) {
          return
        }
        const isVisible = entries[0]?.isIntersecting ?? false
        setIsScrolledToBottom(isVisible)
        checkScrollability()
      },
      {
        root: scrollElement,
        rootMargin: '0px',
        threshold: 0,
      }
    )

    intersectionObserver.observe(sentinelElement)

    const resizeObserver = new ResizeObserver(() => {
      checkScrollability()
    })
    resizeObserver.observe(scrollElement)

    checkScrollability()

    return () => {
      isMounted = false
      intersectionObserver.disconnect()
      resizeObserver.disconnect()
    }
  }, [scrollRef, sentinelRef])

  const showCountButton =
    hiddenCount !== undefined && hiddenCount > 0 && onExpand !== undefined

  // Desktop count button takes priority over scroll-based button
  if (showCountButton) {
    return (
      <div className='mb-6 hidden w-full shrink-0 items-center gap-3 md:flex'>
        <div className='h-px flex-1 bg-gray-100' />
        <button
          type='button'
          className='shrink-0 text-sm/[1.6] text-gray-700 underline'
          onClick={onExpand}
        >
          {t('moreProductsCount', { count: hiddenCount })}
        </button>
        <div className='h-px flex-1 bg-gray-100' />
      </div>
    )
  }

  if (!hasScrollableContent || isScrolledToBottom) {
    return null
  }

  return (
    <div className='flex w-full shrink-0 flex-col items-start gap-2.5 p-2'>
      <div className='flex w-full shrink-0 flex-col items-center'>
        <Button
          type='button'
          size='default'
          scheme='black'
          variant='tertiary'
          onClick={() => {
            setShowMoreProducts(!showMoreProducts)
            if (scrollRef.current) {
              scrollRef.current.scrollTo({
                top: scrollRef.current.scrollHeight,
                behavior: preferredScrollBehavior(),
              })
            }
          }}
          // className='flex cursor-pointer items-center gap-2 p-0'
          aria-expanded={showMoreProducts}
        >
          {t('addToCartModal.moreProducts')}
          <ChevronDownIcon className='h-6 w-6 shrink-0 text-gray-700' />
        </Button>
      </div>
    </div>
  )
}
