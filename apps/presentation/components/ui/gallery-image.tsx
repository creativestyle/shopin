'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { imageProps } from '@/lib/image-loader'

export interface GalleryImageProps {
  src: string
  alt: string
  onZoom?: () => void
  className?: string
  loading?: 'lazy' | 'eager'
  preload?: boolean
  sizes?: string
}

export const GalleryImage: React.FC<GalleryImageProps> = ({
  src,
  alt,
  onZoom,
  className,
  loading,
  preload,
  sizes,
}) => {
  const t = useTranslations('product.gallery')
  const isInteractive = Boolean(onZoom)

  return (
    <div
      className={cn(
        'relative aspect-square overflow-hidden rounded-lg',
        {
          'group cursor-zoom-in': isInteractive,
        },
        className
      )}
      {...(isInteractive && {
        'role': 'button' as const,
        'tabIndex': 0,
        'aria-label': alt
          ? t('openLightboxWithAlt', { alt })
          : t('openLightbox'),
        'onClick': onZoom,
        'onKeyDown': (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onZoom?.()
          }
        },
      })}
    >
      <Image
        {...imageProps(src)}
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        className='object-contain'
        loading={loading}
        preload={preload}
        fetchPriority={preload ? 'high' : undefined}
      />
    </div>
  )
}
