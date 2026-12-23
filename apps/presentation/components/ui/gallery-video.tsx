'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

export interface GalleryVideoProps {
  src: string
  alt: string
  poster?: string
  captionsUrl?: string
  className?: string
}

/** A product video that plays in place with the browser's controls; nothing loads before it is played. */
export const GalleryVideo: React.FC<GalleryVideoProps> = ({
  src,
  alt,
  poster,
  captionsUrl,
  className,
}) => {
  const t = useTranslations('product.gallery')
  const locale = useLocale()

  return (
    <div
      className={cn(
        'relative aspect-square overflow-hidden rounded-lg bg-gray-100',
        className
      )}
    >
      <video
        src={src}
        poster={poster}
        aria-label={alt}
        controls
        playsInline
        preload={poster ? 'none' : 'metadata'}
        // A captions track on another host needs CORS
        crossOrigin={captionsUrl ? 'anonymous' : undefined}
        className='size-full object-contain'
      >
        {captionsUrl && (
          <track
            kind='captions'
            src={captionsUrl}
            srcLang={locale}
            label={t('captions')}
          />
        )}
      </video>
    </div>
  )
}
