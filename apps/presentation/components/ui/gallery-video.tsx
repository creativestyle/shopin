'use client'

import React, { useEffect, useState } from 'react'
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

// A relative URL is the page's own origin
const isOtherOrigin = (url: string) => /^([a-z][a-z\d+.-]*:)?\/\//i.test(url)

/** The track's source: captions on another host are fetched and handed over as an object URL, so the video's host needs no CORS headers. */
function useCaptionsSrc(captionsUrl: string | undefined) {
  const remote = captionsUrl !== undefined && isOtherOrigin(captionsUrl)
  const [loaded, setLoaded] = useState<{ from: string; src: string }>()

  useEffect(() => {
    if (captionsUrl === undefined || !isOtherOrigin(captionsUrl)) {
      return
    }
    const controller = new AbortController()
    let src: string | undefined
    fetch(captionsUrl, { signal: controller.signal })
      .then((response) =>
        response.ok
          ? response.text()
          : Promise.reject(new Error(`captions: ${response.status}`))
      )
      .then((text) => {
        src = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }))
        setLoaded({ from: captionsUrl, src })
      })
      // Unreachable or refused (no CORS headers): the video plays without captions
      .catch(() => undefined)
    return () => {
      controller.abort()
      if (src) {
        URL.revokeObjectURL(src)
      }
    }
  }, [captionsUrl])

  if (!remote) {
    return captionsUrl
  }
  return loaded?.from === captionsUrl ? loaded.src : undefined
}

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
  const captions = useCaptionsSrc(still ? undefined : captionsUrl)

  return (
    <div
      className={cn(
        'relative aspect-square overflow-hidden rounded-lg bg-gray-100',
        // The tile clips the video's own outline: the ring is drawn above the video instead
        "has-focus-visible:after:pointer-events-none has-focus-visible:after:absolute has-focus-visible:after:inset-0 has-focus-visible:after:rounded-lg has-focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-gray-950),inset_0_0_0_4px_var(--color-white)] has-focus-visible:after:content-['']",
        className
      )}
    >
      <video
        src={src}
        poster={poster}
        aria-label={alt}
        controls={!still}
        // WebKit gives a video no tab stop of its own
        tabIndex={still ? undefined : 0}
        playsInline
        preload={poster && !still ? 'none' : 'metadata'}
        className='size-full object-contain outline-none'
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
