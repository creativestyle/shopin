'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

// Inputs that bring up no on-screen keyboard
const NO_KEYBOARD_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

/** Whether focusing this element opens the on-screen keyboard. */
function opensKeyboard(target: EventTarget | null) {
  if (target instanceof HTMLInputElement) {
    return !NO_KEYBOARD_INPUT_TYPES.has(target.type)
  }
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

interface TopBarFrameProps {
  ariaLabel: string
  className?: string
  children: React.ReactNode
}

export function TopBarFrame({
  ariaLabel,
  className,
  children,
}: TopBarFrameProps) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const viewport = window.visualViewport
    const element = ref.current
    if (!viewport || !element) {
      return
    }

    // Only under the keyboard: iOS Safari also reports an offset while scrolling, where sticky already holds the bar
    const update = (focused: EventTarget | null = document.activeElement) => {
      const offset = opensKeyboard(focused)
        ? Math.max(0, viewport.offsetTop)
        : 0
      element.style.transform = offset > 0 ? `translateY(${offset}px)` : ''
    }
    const onViewportChange = () => update()
    const onFocusIn = (event: FocusEvent) => update(event.target)
    // While focusout runs, activeElement is not yet the element that takes focus
    const onFocusOut = (event: FocusEvent) => update(event.relatedTarget)

    update()
    viewport.addEventListener('resize', onViewportChange)
    viewport.addEventListener('scroll', onViewportChange)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      viewport.removeEventListener('resize', onViewportChange)
      viewport.removeEventListener('scroll', onViewportChange)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      element.style.transform = ''
    }
  }, [])

  return (
    <aside
      ref={ref}
      aria-label={ariaLabel}
      tabIndex={0}
      className={cn(
        'container-type-inline-size sticky top-0 z-50 w-full bg-gray-950 py-1.5',
        'outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset',
        className
      )}
    >
      {children}
    </aside>
  )
}
