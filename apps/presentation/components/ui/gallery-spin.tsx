'use client'

import React, { useEffect, useId, useRef, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { imageProps } from '@/lib/image-loader'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import ChevronLeftIcon from '@/public/icons/chevron-left.svg'
import ChevronRightIcon from '@/public/icons/chevron-right.svg'

export interface GallerySpinProps {
  /** In turning order */
  frames: string[]
  alt: string
  className?: string
  sizes?: string
  preload?: boolean
}

const KEY_TURNS: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
}

const turn = (frame: number, by: number, count: number) =>
  (((frame + by) % count) + count) % count

/** A 360° view: once opened, it turns frame by frame on dragging, the arrow keys or its buttons, never on its own. */
export const GallerySpin: React.FC<GallerySpinProps> = ({
  frames,
  alt,
  className,
  sizes,
  preload,
}) => {
  const t = useTranslations('product.gallery.spin')
  const [open, setOpen] = useState(false)
  const [frame, setFrame] = useState(0)
  // Focus stays on a turn button, so its turns are announced here
  const [buttonTurn, setButtonTurn] = useState('')
  const viewerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ x: number; frame: number } | null>(null)
  const hintId = useId()
  const count = frames.length

  // The open button is gone: focus goes to what replaced it
  useEffect(() => {
    if (open) {
      viewerRef.current?.focus()
    }
  }, [open])

  const turnBy = (by: number) => setFrame((current) => turn(current, by, count))
  const angle = (of: number) =>
    t('angle', { degrees: Math.round((of * 360) / count) })

  const turnByButton = (by: number) => {
    const next = turn(frame, by, count)
    setFrame(next)
    setButtonTurn(angle(next))
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const by = KEY_TURNS[event.key]
    const to =
      event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : undefined
    if (by === undefined && to === undefined) {
      return
    }
    event.preventDefault()
    if (to === undefined) {
      turnBy(by!)
    } else {
      setFrame(to)
    }
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: event.clientX, frame }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  // Dragging across the whole view turns it once
  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    const width = event.currentTarget.clientWidth || 1
    const by = Math.round(((event.clientX - drag.x) / width) * count)
    setFrame(turn(drag.frame, by, count))
  }

  const endDrag = () => {
    dragRef.current = null
  }

  const container = cn(
    'relative aspect-square overflow-hidden rounded-lg',
    className
  )

  if (!open) {
    return (
      <div className={container}>
        <Image
          {...imageProps(frames[0]!)}
          src={frames[0]!}
          alt={alt}
          fill
          sizes={sizes}
          className='object-contain'
          preload={preload}
          fetchPriority={preload ? 'high' : undefined}
        />
        <Button
          variant='secondary'
          scheme='black'
          size='sm'
          className='absolute bottom-3 left-1/2 -translate-x-1/2'
          onClick={() => setOpen(true)}
        >
          {t('open')}
        </Button>
      </div>
    )
  }

  return (
    <div className={container}>
      <div
        ref={viewerRef}
        role='slider'
        tabIndex={0}
        aria-label={t('label', { alt })}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={frame + 1}
        aria-valuetext={angle(frame)}
        aria-describedby={hintId}
        // The ring is drawn above the frames, which cover the slider's own box
        className="absolute inset-0 cursor-grab touch-pan-y rounded-lg outline-none select-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:rounded-lg focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-gray-950),inset_0_0_0_4px_var(--color-white)] focus-visible:after:content-[''] active:cursor-grabbing"
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {frames.map((src, index) => (
          <Image
            key={`${index}-${src}`}
            {...imageProps(src)}
            src={src}
            alt=''
            fill
            sizes={sizes}
            loading='eager'
            draggable={false}
            className={cn('object-contain', index !== frame && 'invisible')}
          />
        ))}
      </div>
      <div className='pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-2'>
        <Button
          variant='secondary'
          scheme='black'
          size='icon-sm'
          className='pointer-events-auto'
          aria-label={t('turnLeft')}
          onClick={() => turnByButton(-1)}
        >
          <ChevronLeftIcon
            className='size-4'
            aria-hidden='true'
          />
        </Button>
        <p
          id={hintId}
          className='rounded-full bg-white px-3 py-1 text-center text-xs text-gray-950'
        >
          {t('hint')}
        </p>
        <Button
          variant='secondary'
          scheme='black'
          size='icon-sm'
          className='pointer-events-auto'
          aria-label={t('turnRight')}
          onClick={() => turnByButton(1)}
        >
          <ChevronRightIcon
            className='size-4'
            aria-hidden='true'
          />
        </Button>
      </div>
      <p
        aria-live='polite'
        className='sr-only'
      >
        {buttonTurn}
      </p>
    </div>
  )
}
