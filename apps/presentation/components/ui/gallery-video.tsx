'use client'

import React, { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

export interface GalleryVideoProps {
  src: string
  alt: string
  poster?: string
  captionsUrl?: string
  className?: string
  /** Its first frame only, no controls: a preview of what Load more shows */
  still?: boolean
}

// A captions track on another host needs the video in CORS mode; a relative URL is the page's own origin
const isOtherOrigin = (url: string) => /^([a-z][a-z\d+.-]*:)?\/\//i.test(url)

/** A product video that plays in place with the browser's controls; nothing loads before it is played. */
export const GalleryVideo: React.FC<GalleryVideoProps> = ({
  src,
  alt,
  poster,
  captionsUrl,
  className,
  still = false,
}) => {
  const t = useTranslations('product.gallery')
  const playRequested = useRef(false)
  // A video host without CORS headers fails the video in CORS mode: it then plays without captions
  const [fallback, setFallback] = useState<'idle' | 'autoplay' | null>(null)
  const captions = still || fallback ? undefined : captionsUrl
  const corsMode = captions !== undefined && isOtherOrigin(captions)

  return (
    <div
      className={cn(
        'relative aspect-square overflow-hidden rounded-lg bg-gray-100',
        className
      )}
    >
      <video
        key={fallback ?? 'with-captions'}
        src={src}
        poster={poster}
        aria-label={alt}
        controls={!still}
        // Focusable in every browser, so Space plays it from the keyboard
        tabIndex={still ? undefined : 0}
        playsInline
        preload={poster && !still ? 'none' : 'metadata'}
        autoPlay={fallback === 'autoplay'}
        crossOrigin={corsMode ? 'anonymous' : undefined}
        onPlay={() => {
          playRequested.current = true
        }}
        onError={
          corsMode
            ? () => setFallback(playRequested.current ? 'autoplay' : 'idle')
            : undefined
        }
        className='size-full object-contain'
      >
        {captions && (
          <track
            kind='captions'
            src={captions}
            label={t('captions')}
          />
        )}
      </video>
    </div>
  )
}
