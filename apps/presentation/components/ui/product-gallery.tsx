'use client'

import React from 'react'
import {
  galleryImages,
  type ProductGalleryMedia,
  type ProductGalleryResponse,
} from '@core/contracts/product/product-gallery'
import { cn } from '@/lib/utils'
import { GalleryImage } from '@/components/ui/gallery-image'
import { GallerySpin } from '@/components/ui/gallery-spin'
import { GalleryVideo } from '@/components/ui/gallery-video'
import { GradientOverlay } from '@/components/ui/gradient-overlay'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import PlusIcon from '@/public/icons/plus.svg'
import { Carousel, CarouselSlide } from '@/components/ui/carousel'
import { GalleryDialog } from '@/components/ui/gallery-dialog'

export interface ProductGalleryProps extends ProductGalleryResponse {
  className?: string
  initialVisible?: number
}

// Desktop grid is hidden below 1024px; 1px fallback tells the browser to pick the
// smallest srcset entry for CSS-hidden tiles rather than defaulting to 100vw.
const DESKTOP_GRID_SIZES =
  '(min-width: 1920px) 708px, (min-width: 1024px) calc((100vw - 32rem) / 2), 1px'

// Carousel is hidden at 1024px and above (lg:hidden); same rationale as above.
const CAROUSEL_SIZES =
  '(max-width: 639px) 83vw, (max-width: 767px) 67vw, (max-width: 1023px) 31vw, 1px'

// What a tile's keyboard user lands on: the zoom button, the video, or Open 360° view
const FOCUSABLE_IN_TILE = '[tabindex="0"], button'

export const ProductGallery: React.FC<ProductGalleryProps> = ({
  media,
  className,
  initialVisible = 6,
}) => {
  const t = useTranslations('product.gallery')
  const [visibleCount, setVisibleCount] = React.useState(initialVisible)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [dialogIndex, setDialogIndex] = React.useState(0)
  const gridRef = React.useRef<HTMLDivElement>(null)
  const firstShownRef = React.useRef<number | null>(null)

  const canShowMore = media.length > visibleCount
  // The lightbox shows the images only
  const images = galleryImages(media)

  const openDialog = (mediaIndex: number) => {
    setDialogIndex(
      media.slice(0, mediaIndex).filter(({ type }) => type === 'image').length
    )
    setDialogOpen(true)
  }

  const showMore = () => {
    firstShownRef.current = visibleCount
    setVisibleCount(media.length)
  }

  // Load more is gone: focus goes to the first tile it showed
  React.useEffect(() => {
    const index = firstShownRef.current
    if (index === null) {
      return
    }
    firstShownRef.current = null
    const tile = gridRef.current?.children[index] as HTMLElement | undefined
    const target = tile?.matches(FOCUSABLE_IN_TILE)
      ? tile
      : tile?.querySelector<HTMLElement>(FOCUSABLE_IN_TILE)
    target?.focus()
  }, [visibleCount])

  const renderTile = (
    item: ProductGalleryMedia,
    idx: number,
    {
      sizes,
      className,
      eager,
    }: { sizes: string; className?: string; eager: boolean }
  ) => {
    switch (item.type) {
      case 'image':
        return (
          <GalleryImage
            src={item.src}
            alt={item.alt}
            onZoom={() => openDialog(idx)}
            sizes={sizes}
            className={className}
            loading={eager ? 'eager' : undefined}
            preload={idx === 0}
          />
        )
      case 'video':
        return (
          <GalleryVideo
            // Another video (another variant's) gets a new player, with nothing carried over
            key={`${item.src} ${item.captionsUrl ?? ''}`}
            src={item.src}
            alt={item.alt}
            poster={item.poster}
            captionsUrl={item.captionsUrl}
            className={className}
          />
        )
      case 'spin':
        return (
          <GallerySpin
            // Other frames (another variant's) get a new, closed viewer
            key={item.frames.join('|')}
            frames={item.frames}
            alt={item.alt}
            sizes={sizes}
            className={className}
            preload={idx === 0}
          />
        )
    }
  }

  const tiles = media.map((item, idx) => (
    <React.Fragment key={idx}>
      {renderTile(item, idx, {
        sizes: DESKTOP_GRID_SIZES,
        eager: idx < visibleCount,
      })}
    </React.Fragment>
  ))

  const visibleTiles = tiles.slice(0, visibleCount)
  // Previews only: a video or 360° view shows a still, not its player
  const still = (src: string, alt: string) => (
    <GalleryImage
      src={src}
      alt={alt}
      sizes={DESKTOP_GRID_SIZES}
    />
  )
  const truncatedTiles = media
    .slice(visibleCount, visibleCount + 2)
    .map((item, i) => {
      switch (item.type) {
        case 'image':
          return tiles[visibleCount + i]
        case 'video':
          return item.poster ? (
            still(item.poster, item.alt)
          ) : (
            <GalleryVideo
              src={item.src}
              alt={item.alt}
              still
            />
          )
        case 'spin':
          return still(item.frames[0]!, item.alt)
      }
    })

  // All media for mobile carousel
  const carouselSlides = media.map((item, idx) => (
    <CarouselSlide
      key={`carousel-${idx}`}
      className='h-84 lg:h-auto'
    >
      {renderTile(item, idx, {
        sizes: CAROUSEL_SIZES,
        className: 'h-full lg:aspect-square lg:h-auto',
        eager: idx === 0,
      })}
    </CarouselSlide>
  ))

  return (
    <div className={cn('relative', className)}>
      {/* Mobile Carousel (up to 1024px) */}
      <div
        className='lg:hidden'
        data-testid='gallery-carousel'
      >
        <Carousel
          gridConfig={{
            base: 1.2,
            sm: 1.5,
            md: 3.2,
          }}
          style={{ '--carousel-gap': '8px' } as React.CSSProperties}
          navigation={media.length > 1}
          scrollbar={media.length > 1}
        >
          {carouselSlides}
        </Carousel>
      </div>

      {/* Desktop Grid (1024px and above) */}
      <div
        ref={gridRef}
        className='hidden grid-cols-2 gap-4 lg:grid'
        data-testid='gallery-grid'
      >
        {visibleTiles}

        {canShowMore && (
          <>
            {/* Truncated previews to hint more content */}
            {truncatedTiles.map((node, i) => (
              <div
                key={`trunc-${i}`}
                className='relative h-30 overflow-hidden rounded-lg'
              >
                {node}
              </div>
            ))}

            {/* Gradient + Load more */}
            <div className='relative col-span-2'>
              <GradientOverlay
                direction='bottom'
                className='rounded-b-lg'
              />
              <div className='relative z-10 -mt-6'>
                <div className='flex w-full items-center justify-center'>
                  <Button
                    variant='tertiary'
                    scheme='black'
                    data-testid='load-more-photos'
                    onClick={showMore}
                  >
                    <PlusIcon
                      className='size-4'
                      aria-hidden='true'
                    />
                    {t('loadMore')}
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {images.length > 0 && (
        <GalleryDialog
          images={images}
          startIndex={dialogIndex}
          isOpen={dialogOpen}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </div>
  )
}
